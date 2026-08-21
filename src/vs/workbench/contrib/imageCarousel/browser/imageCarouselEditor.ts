consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addDisposableListener, clearNode, Dimension, EventType, h } from '../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { clamp } from '../../../../base/common/numbers.js';
import { isMacintosh } from '../../../../base/common/platform.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize } from '../../../../nls.js';
import { IEditorOptions } from '../../../../platform/editor/common/editor.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '../../../common/editor.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { IWebviewElement, IWebviewService } from '../../webview/browser/webview.js';
import { ImageCarouselEditorInput } from './imageCarouselEditorInput.js';
import { ICarouselImage, ICarouselSection, isVideoMimeType } from './imageCarouselTypes.js';

/**
 * A flat entry referencing a specific image within a section, used
 * for global index-based navigation across all sections.
 */
interface IFlatImageEntry {
	readonly sectionIndex: number;
	readonly imageIndexInSection: number;
	readonly image: ICarouselImage;
}

type ZoomScale = number | 'fit';

const SCALE_PINCH_FACTOR = 0.075;
const MAX_SCALE = 20;
const MIN_SCALE = 0.1;
const PIXELATION_THRESHOLD = 3;
const ZOOM_LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.5, 2, 3, 5, 7, 10, 15, 20];

export class ImageCarouselEditor extends EditorPane {
	static readonly ID = 'workbench.editor.imageCarousel';

	private _container: HTMLElement | undefined;
	private _currentIndex: number = 0;
	private _zoomScale: ZoomScale = 'fit';
	private _sections: ReadonlyArray<ICarouselSection> = [];
	private _flatImages: IFlatImageEntry[] = [];
	private readonly _contentDisposables = this._register(new DisposableStore());
	private readonly _imageDisposables = this._register(new DisposableStore());
	private readonly _blobUrlCache = new Map<string, string>();

	private _videoWebview: IWebviewElement | undefined;
	private _elements: {
		root: HTMLElement;
		imageArea: HTMLElement;
		mainImageContainer: HTMLElement;
		mainImage: HTMLImageElement;
		videoContainer: HTMLElement;
		captionText: HTMLElement;
		captionSeparator: HTMLElement;
		counter: HTMLElement;
		ariaStatus: HTMLElement;
		prevBtn: HTMLButtonElement;
		nextBtn: HTMLButtonElement;
		sectionsContainer: HTMLElement;
	} | undefined;
	private _thumbnailElements: HTMLElement[] = [];

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IFileService private readonly _fileService: IFileService,
		@IWebviewService private readonly _webviewService: IWebviewService
	) {
		super(ImageCarouselEditor.ID, group, telemetryService, themeService, storageService);
	}

	protected override createEditor(parent: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering createEditor(parent=${parent})`);
		this._container = h('div.image-carousel-editor').root;
		parent.appendChild(this._container);
		consoleObservableLogger.debug(`<<< Exiting createEditor(parent=${parent})`);
	}

	override async setInput(input: ImageCarouselEditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		await super.setInput(input, options, context, token);

		this._sections = input.collection.sections;
		this._flatImages = [];
		for (let s = 0; s < this._sections.length; s++) {
			for (let i = 0; i < this._sections[s].images.length; i++) {
				this._flatImages.push({ sectionIndex: s, imageIndexInSection: i, image: this._sections[s].images[i] });
			}
		}
		this._currentIndex = Math.min(input.startIndex, Math.max(0, this._flatImages.length - 1));
		this.buildSlideshow();
	}

	override clearInput(): void {
		this._videoWebview?.dispose();
		this._videoWebview = undefined;
		this._contentDisposables.clear();
		consoleObservableLogger.debug(`clearInput(): this._videoWebview → ${this._videoWebview}`);
		this._imageDisposables.clear();
		this._revokeCachedBlobUrls();
		this._zoomScale = 'fit';
		if (this._container) {
			consoleObservableLogger.debug('>>> Entering clearInput()');
			clearNode(this._container);
		}
		this._elements = undefined;
		consoleObservableLogger.debug(`clearInput(): this._zoomScale → ${this._zoomScale}`);
		consoleObservableLogger.debug(`clearInput(): this._elements → ${this._elements}`);
		this._thumbnailElements = [];
		super.clearInput();
	}

	private _isCurrentVideo(): boolean {
		consoleObservableLogger.debug('>>> Entering _isCurrentVideo()');
		const entry = this._flatImages[this._currentIndex];
		consoleObservableLogger.debug('<<< Exiting _isCurrentVideo()');
		return !!entry && isVideoMimeType(entry.image.mimeType);
	}

	/**
	 * Build the full DOM skeleton. Called once per setInput.
	 */
	private buildSlideshow(): void {
		if (!this._container) {
			consoleObservableLogger.debug('>>> Entering buildSlideshow()');
			consoleObservableLogger.debug('<<< Exiting buildSlideshow()');
			return;
		}

		this._contentDisposables.clear();
		this._imageDisposables.clear();
		this._revokeCachedBlobUrls();
		clearNode(this._container);

		if (this._flatImages.length === 0) {
			const empty = h('div.empty-message');
			consoleObservableLogger.debug(`buildSlideshow(): empty → ${empty}`);
			empty.root.textContent = localize('imageCarousel.noImages', "No images to display");
			this._container.appendChild(empty.root);
			return;
		}

		const elements = h('div.slideshow-container', [
			h('div.image-area@imageArea', [
				h('div.main-image-container@mainImageContainer', [
					h('img.main-image@mainImage'),
					h('div.video-container@videoContainer'),
				]),
				h('button.nav-arrow.prev-arrow@prevBtn', { ariaLabel: localize('imageCarousel.previousImage', "Previous image") }, [
					h('span.codicon.codicon-chevron-left', { ariaHidden: 'true' }),
				]),
				h('button.nav-arrow.next-arrow@nextBtn', { ariaLabel: localize('imageCarousel.nextImage', "Next image") }, [
					h('span.codicon.codicon-chevron-right', { ariaHidden: 'true' }),
				]),
			]),
			h('div.bottom-bar@bottomBar', [
				h('div.image-info-bar', [
					h('span.caption-text@captionText'),
					h('span.caption-separator@captionSeparator'),
					h('span.image-counter@counter'),
				]),
				h('div.sections-container@sectionsContainer'),
				h('span.sr-only@ariaStatus'),
			]),
		]);

		// ARIA: set up slideshow container for screen readers
		elements.root.setAttribute('role', 'group');
		elements.root.setAttribute('aria-label', localize('imageCarousel.ariaLabel', "Images Preview"));
		elements.captionSeparator.setAttribute('aria-hidden', 'true');
		elements.ariaStatus.setAttribute('aria-live', 'polite');
		elements.ariaStatus.setAttribute('aria-atomic', 'true');
		elements.sectionsContainer.setAttribute('role', 'group');
		elements.sectionsContainer.setAttribute('aria-label', localize('imageCarousel.thumbnails', "Image thumbnails"));

		this._elements = {
			root: elements.root,
			imageArea: elements.imageArea,
			mainImageContainer: elements.mainImageContainer,
			mainImage: elements.mainImage as HTMLImageElement,
			videoContainer: elements.videoContainer,
			captionText: elements.captionText,
			captionSeparator: elements.captionSeparator,
			counter: elements.counter,
			ariaStatus: elements.ariaStatus,
			prevBtn: elements.prevBtn as HTMLButtonElement,
			nextBtn: elements.nextBtn as HTMLButtonElement,
			sectionsContainer: elements.sectionsContainer,
		};

		consoleObservableLogger.debug(`buildSlideshow(): this._elements → ${this._elements}`);
		// Initialize image in fit mode
		this._elements.mainImage.classList.add('scale-to-fit');
		this._elements.mainImage.alt = '';

		// Hide video container initially
		this._elements.videoContainer.style.display = 'none';

		// Navigation listeners
		this._contentDisposables.add(addDisposableListener(this._elements.prevBtn, 'click', () => {
			if (this._currentIndex > 0) {
				this._currentIndex--;
				this.updateCurrentImage();
			}
		}));
		this._contentDisposables.add(addDisposableListener(this._elements.nextBtn, 'click', () => {
			if (this._currentIndex < this._flatImages.length - 1) {
				this._currentIndex++;
				this.updateCurrentImage();
			}
		}));

		// Keyboard navigation
		this._contentDisposables.add(addDisposableListener(elements.root, EventType.KEY_DOWN, e => {
			const event = new StandardKeyboardEvent(e);
			consoleObservableLogger.debug(`buildSlideshow(): event → ${event}`);
			if (event.keyCode === KeyCode.LeftArrow) {
				this.previous();
				event.stopPropagation();
				event.preventDefault();
			} else if (event.keyCode === KeyCode.RightArrow) {
				this.next();
				event.stopPropagation();
				event.preventDefault();
			}
		}));
		elements.root.tabIndex = 0;

		// Zoom: scroll wheel + modifier key (Ctrl on Win/Linux, Alt on Mac) or pinch
		this._contentDisposables.add(addDisposableListener(this._elements.imageArea, EventType.MOUSE_WHEEL, (e: WheelEvent) => {
			if (this._isCurrentVideo()) {
				return;
			}
			const isZoomModifier = isMacintosh ? e.altKey : e.ctrlKey;
			if (!isZoomModifier && !e.ctrlKey) {
				return;
			}
			e.preventDefault();

			if (e.deltaY === 0) {
				return;
			}

			if (this._zoomScale === 'fit') {
				this._initZoomFromFit();
			}

			const delta = e.deltaY > 0 ? 1 : -1;
			this._applyZoom((this._zoomScale as number) * (1 - delta * SCALE_PINCH_FACTOR));
		}, { passive: false }));

		// Zoom: single click to zoom in/out (like image preview)
		// Track modifier keys at mousedown time
		let clickCtrlPressed = false;
		consoleObservableLogger.debug(`buildSlideshow(): clickCtrlPressed → ${clickCtrlPressed}`);
		let clickAltPressed = false;
		consoleObservableLogger.debug(`buildSlideshow(): clickAltPressed → ${clickAltPressed}`);
		this._contentDisposables.add(addDisposableListener(this._elements.mainImageContainer, EventType.MOUSE_DOWN, (e: MouseEvent) => {
			if (e.button !== 0) {
				return;
			}
			clickCtrlPressed = e.ctrlKey;
			clickAltPressed = e.altKey;
		}));
		this._contentDisposables.add(addDisposableListener(this._elements.mainImageContainer, EventType.CLICK, (e: MouseEvent) => {
			if (e.button !== 0 || this._isCurrentVideo()) {
				return;
			}
			const isZoomOut = isMacintosh ? clickAltPressed : clickCtrlPressed;
			if (isZoomOut) {
				this._zoomOut();
			} else {
				this._zoomIn();
			}
		}));

		// Update zoom-out cursor class when modifier key is held
		const updateZoomCursor = (e: KeyboardEvent) => {
			consoleObservableLogger.debug(`>>> Entering updateZoomCursor(e=${e})`);
			const isZoomOut = isMacintosh ? e.altKey : e.ctrlKey;
			this._elements!.mainImageContainer.classList.toggle('zoom-out', isZoomOut);
			consoleObservableLogger.debug(`<<< Exiting updateZoomCursor(e=${e})`);
		};
		this._contentDisposables.add(addDisposableListener(elements.root, EventType.KEY_DOWN, updateZoomCursor));
		this._contentDisposables.add(addDisposableListener(elements.root, EventType.KEY_UP, updateZoomCursor));

		// Build section thumbnails
		this._thumbnailElements = [];
		let flatIndex = 0;
		consoleObservableLogger.debug(`buildSlideshow(): this._thumbnailElements → ${this._thumbnailElements}`);
		for (let s = 0; s < this._sections.length; s++) {
			const section = this._sections[s];

			// Add separator between sections (not before the first)
			if (s > 0 && this._sections.length > 1) {
				const separator = h('div.thumbnail-separator').root;
				consoleObservableLogger.debug(`buildSlideshow(): separator → ${separator}`);
				separator.setAttribute('aria-hidden', 'true');
				this._elements.sectionsContainer.appendChild(separator);
			}

			for (let i = 0; i < section.images.length; i++) {
				const image = section.images[i];
				const currentFlatIndex = flatIndex;
				const isItemVideo = isVideoMimeType(image.mimeType);
				consoleObservableLogger.debug(`buildSlideshow(): isItemVideo → ${isItemVideo}`);

				const btn = document.createElement('button');
				consoleObservableLogger.debug(`buildSlideshow(): btn → ${btn}`);
				btn.className = isItemVideo ? 'thumbnail video-thumbnail' : 'thumbnail';
				btn.ariaLabel = isItemVideo
					? localize('imageCarousel.thumbnailLabelVideo', "Video {0} of {1}", currentFlatIndex + 1, this._flatImages.length)
					: localize('imageCarousel.thumbnailLabelImage', "Image {0} of {1}", currentFlatIndex + 1, this._flatImages.length);

				consoleObservableLogger.debug(`buildSlideshow(): btn.className → ${btn.className}`);
				consoleObservableLogger.debug(`buildSlideshow(): btn.ariaLabel → ${btn.ariaLabel}`);
				if (isItemVideo) {
					const icon = h('span.codicon.codicon-play.thumbnail-play-icon');
					consoleObservableLogger.debug(`buildSlideshow(): icon → ${icon}`);
					icon.root.setAttribute('aria-hidden', 'true');
					btn.appendChild(icon.root);
				} else {
					const img = document.createElement('img');
					consoleObservableLogger.debug(`buildSlideshow(): img → ${img}`);
					img.className = 'thumbnail-image';
					img.alt = image.name;
					consoleObservableLogger.debug(`buildSlideshow(): img.className → ${img.className}`);
					consoleObservableLogger.debug(`buildSlideshow(): img.alt → ${img.alt}`);
					const thumbnailDisposables = this._contentDisposables.add(new DisposableStore());
					consoleObservableLogger.debug(`buildSlideshow(): thumbnailDisposables → ${thumbnailDisposables}`);

					const markBroken = () => {
						consoleObservableLogger.debug('>>> Entering markBroken()');
						if (thumbnailDisposables.isDisposed) {
							return;
						}

						if (!btn.classList.contains('broken')) {
							btn.classList.add('broken');
							img.removeAttribute('src');
							img.alt = '';
							img.remove();
							const fallback = h('span.codicon.codicon-warning.thumbnail-broken-icon');
							consoleObservableLogger.debug(`markBroken(): fallback → ${fallback}`);
							fallback.root.setAttribute('aria-hidden', 'true');
							btn.appendChild(fallback.root);
						}
						consoleObservableLogger.debug('<<< Exiting markBroken()');
					};

					this._loadBlobUrl(image).then(url => {
						if (thumbnailDisposables.isDisposed) {
							return;
						}

						if (url) {
							const preloader = new Image();
							consoleObservableLogger.debug(`buildSlideshow(): preloader → ${preloader}`);
							thumbnailDisposables.add(addDisposableListener(preloader, 'load', () => {
								if (btn.classList.contains('broken')) {
									return;
								}
								img.src = url;
								consoleObservableLogger.debug(`buildSlideshow(): img.src → ${img.src}`);
								if (!img.parentElement) {
									btn.appendChild(img);
								}
							}));
							thumbnailDisposables.add(addDisposableListener(preloader, 'error', () => {
								markBroken();
							}));
							preloader.src = url;
						} else {
							markBroken();
						}
					}, () => {
						markBroken();
					});
					thumbnailDisposables.add(addDisposableListener(img, 'error', () => {
						markBroken();
					}));
				}

				this._contentDisposables.add(addDisposableListener(btn, 'click', () => {
					this._currentIndex = currentFlatIndex;
					this.updateCurrentImage();
					consoleObservableLogger.debug(`buildSlideshow(): this._currentIndex → ${this._currentIndex}`);
				}));

				this._elements.sectionsContainer.appendChild(btn);
				this._thumbnailElements.push(btn);
				flatIndex++;
			}
		}

		this._container.appendChild(elements.root);

		// Set initial image
		this.updateCurrentImage();
	}

	/**
	 * Update only the changing parts: main image src, caption, button states, thumbnail selection.
	 * No DOM teardown/rebuild — eliminates the blank flash.
	 */
	private async updateCurrentImage(): Promise<void> {
		if (!this._elements) {
			consoleObservableLogger.debug('>>> Entering updateCurrentImage()');
			consoleObservableLogger.debug('<<< Exiting updateCurrentImage()');
			return;
		}

		// Capture the navigation index before starting async work so that
		// we can discard stale results if the user navigates while loading/decoding.
		const navigationIndex = this._currentIndex;

		// Swap main image using cached/lazy-loaded blob URL.
		// Pre-decode via decode() before assigning to <img> so the browser
		// decodes on a worker thread, avoiding main-thread stalls during commit.
		const entry = this._flatImages[navigationIndex];
		const currentImage = entry.image;
		const isVideo = isVideoMimeType(currentImage.mimeType);
		consoleObservableLogger.debug(`updateCurrentImage(): isVideo → ${isVideo}`);

		if (isVideo) {
			// Show video container, hide image
			this._elements.mainImage.style.display = 'none';
			this._elements.videoContainer.style.display = '';
			this._elements.mainImageContainer.classList.remove('zoomed');
			this._elements.mainImageContainer.style.cursor = 'default';

			// Load raw data to send via postMessage
			const rawData = await this._loadRawData(currentImage);
			consoleObservableLogger.debug(`updateCurrentImage(): rawData → ${rawData}`);
			if (this._currentIndex !== navigationIndex) {
				return;
			}

			const nonce = generateUuid();
			const videoHtml = `<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src blob: data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
<style nonce="${nonce}">html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}
video{width:100%;height:100%;object-fit:contain;outline:none}</style>
</head><body>
<video id="v" controls></video>
<script nonce="${nonce}">
window.addEventListener("message",function(e){var m=e.data;if(m.type==="loadVideo"){var b=new Blob([m.data],{type:m.mimeType});document.getElementById("v").src=URL.createObjectURL(b);}});
</script>
</body></html>`;

			// Reuse existing webview or create one on first video navigation
			let webview: IWebviewElement;
			if (!this._videoWebview) {
				webview = this._contentDisposables.add(this._webviewService.createWebviewElement({
					title: currentImage.name,
					options: { disableServiceWorker: true },
					contentOptions: { allowScripts: true },
					extension: undefined,
				}));
				webview.mountTo(this._elements.videoContainer, this.window);
				this._videoWebview = webview;
			} else {
				consoleObservableLogger.debug(`updateCurrentImage(): this._videoWebview → ${this._videoWebview}`);
				webview = this._videoWebview;
			}

			webview.setHtml(videoHtml);

			// Send the video data to the webview via postMessage
			const buffer = (rawData as Uint8Array<ArrayBuffer>).buffer;
			consoleObservableLogger.debug(`updateCurrentImage(): buffer → ${buffer}`);
			webview.postMessage({ type: 'loadVideo', data: buffer, mimeType: currentImage.mimeType }, [buffer]);
		} else {
			// Show image, hide video container
			this._elements.videoContainer.style.display = 'none';
			this._elements.mainImage.style.display = '';
			this._elements.mainImageContainer.style.cursor = '';

			const url = await this._loadBlobUrl(currentImage);
			consoleObservableLogger.debug(`updateCurrentImage(): url → ${url}`);

			// If the user navigated while loading the blob URL, discard this result.
			if (this._currentIndex !== navigationIndex) {
				return;
			}

			const tmp = new Image();
			tmp.src = url;
			consoleObservableLogger.debug(`updateCurrentImage(): tmp.src → ${tmp.src}`);
			tmp.decode().then(() => {
				// Only apply if user hasn't navigated away during decode
				if (this._currentIndex === navigationIndex && this._elements) {
					this._elements.mainImage.src = url;
					this._elements.mainImage.alt = currentImage.name;
				}
			}, () => {
				// Decode failed (invalid image) — still show src for browser fallback
				if (this._currentIndex === navigationIndex && this._elements) {
					this._elements.mainImage.src = url;
					this._elements.mainImage.alt = currentImage.name;
				}
			});
		}

		// Reset zoom when switching images
		this._applyZoom('fit');

		// Update info bar: caption + separator + counter
		if (currentImage.caption) {
			this._elements.captionText.textContent = currentImage.caption;
			this._elements.captionText.style.display = '';
			this._elements.captionSeparator.style.display = '';
		} else {
			this._elements.captionText.textContent = '';
			this._elements.captionText.style.display = 'none';
			this._elements.captionSeparator.style.display = 'none';
		}
		this._elements.counter.textContent = localize('imageCarousel.counter', "{0} / {1}", navigationIndex + 1, this._flatImages.length);

		// Announce to screen readers with full context (position + caption/name)
		const itemKind = isVideo
			? localize('imageCarousel.kindVideo', "Video")
			: localize('imageCarousel.kindImage', "Image");
		this._elements.ariaStatus.textContent = currentImage.caption
			? localize('imageCarousel.statusWithCaption', "{0} {1} of {2}: {3}", itemKind, navigationIndex + 1, this._flatImages.length, currentImage.caption)
			: localize('imageCarousel.statusWithName', "{0} {1} of {2}: {3}", itemKind, navigationIndex + 1, this._flatImages.length, currentImage.name);

		// Update button states
		this._elements.prevBtn.disabled = navigationIndex === 0;
		this._elements.nextBtn.disabled = navigationIndex === this._flatImages.length - 1;

		// Update thumbnail selection — only toggle active class and
		// call getBoundingClientRect on the active thumbnail to avoid
		// layout thrashing across all thumbnails on every navigation.
		for (let i = 0; i < this._thumbnailElements.length; i++) {
			const isActive = i === navigationIndex;
			const thumbnail = this._thumbnailElements[i];
			consoleObservableLogger.debug(`updateCurrentImage(): thumbnail → ${thumbnail}`);
			thumbnail.classList.toggle('active', isActive);
			if (isActive) {
				thumbnail.setAttribute('aria-current', 'page');
			} else {
				thumbnail.removeAttribute('aria-current');
			}
		}

		// Scroll the active thumbnail into view without blocking the main thread.
		// Using scrollIntoView with 'nearest' avoids forced layout from
		// getBoundingClientRect + scrollLeft and is handled efficiently by
		// the browser's scroll machinery.
		const activeThumbnail = this._thumbnailElements[navigationIndex];
		if (activeThumbnail) {
			activeThumbnail.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}

		// Update editor title to reflect current section
		if (this.input instanceof ImageCarouselEditorInput) {
			const currentSection = this._sections[entry.sectionIndex];
			this.input.setName(currentSection.title || this.input.collection.title);
		}

		// Preload adjacent images for smoother navigation
		this._preloadAdjacentImages();
	}

	private async _loadBlobUrl(image: ICarouselImage): Promise<string> {
		const cached = this._blobUrlCache.get(image.id);
		consoleObservableLogger.debug(`_loadBlobUrl(image=${image}): cached → ${cached}`);
		if (cached) {
			consoleObservableLogger.debug(`>>> Entering _loadBlobUrl(image=${image})`);
			consoleObservableLogger.debug(`<<< Exiting _loadBlobUrl(image=${image})`);
			return cached;
		}

		let buffer: Uint8Array;
		if (image.data) {
			// Handle both VSBuffer (has .buffer property) and raw Uint8Array from chat attachments
			buffer = image.data instanceof Uint8Array ? image.data : image.data.buffer;
		} else if (image.uri) {
			const content = await this._fileService.readFile(image.uri);
			consoleObservableLogger.debug(`_loadBlobUrl(image=${image}): content → ${content}`);
			buffer = content.value.buffer;
		} else {
			return '';
		}

		const blob = new Blob([buffer as Uint8Array<ArrayBuffer>], { type: image.mimeType });
		consoleObservableLogger.debug(`_loadBlobUrl(image=${image}): blob → ${blob}`);
		const url = URL.createObjectURL(blob);
		consoleObservableLogger.debug(`_loadBlobUrl(image=${image}): url → ${url}`);
		this._blobUrlCache.set(image.id, url);
		return url;
	}

	private _revokeCachedBlobUrls(): void {
		for (const url of this._blobUrlCache.values()) {
			consoleObservableLogger.debug('>>> Entering _revokeCachedBlobUrls()');
			consoleObservableLogger.debug('<<< Exiting _revokeCachedBlobUrls()');
			URL.revokeObjectURL(url);
		}
		this._blobUrlCache.clear();
	}

	private async _loadRawData(image: ICarouselImage): Promise<Uint8Array> {
		if (image.data) {
			consoleObservableLogger.debug(`>>> Entering _loadRawData(image=${image})`);
			consoleObservableLogger.debug(`<<< Exiting _loadRawData(image=${image})`);
			return image.data instanceof Uint8Array ? image.data : image.data.buffer;
		} else if (image.uri) {
			const content = await this._fileService.readFile(image.uri);
			consoleObservableLogger.debug(`_loadRawData(image=${image}): content → ${content}`);
			return content.value.buffer;
		}
		return new Uint8Array(0);
	}

	private _preloadAdjacentImages(): void {
		for (const idx of [this._currentIndex - 1, this._currentIndex + 1]) {
			consoleObservableLogger.debug('>>> Entering _preloadAdjacentImages()');
			if (idx >= 0 && idx < this._flatImages.length) {
				const adjacentImage = this._flatImages[idx].image;
				if (isVideoMimeType(adjacentImage.mimeType)) {
					// For video, preload raw data into the file service cache
					this._loadRawData(adjacentImage).catch(() => { /* ignore */ });
				} else {
					this._loadBlobUrl(adjacentImage).then(url => {
						// Pre-decode via decode() so the compositor doesn't block
						// the main thread decoding this image during commit.
						const img = new Image();
						consoleObservableLogger.debug(`_preloadAdjacentImages(): img → ${img}`);
						img.src = url;
						img.decode().catch(() => { /* invalid image */ });
					});
					consoleObservableLogger.debug('<<< Exiting _preloadAdjacentImages()');
				}
			}
		}
	}

	previous(): void {
		if (this._currentIndex > 0) {
			consoleObservableLogger.debug('>>> Entering previous()');
			this._currentIndex--;
			this.updateCurrentImage();
			consoleObservableLogger.debug('<<< Exiting previous()');
		}
	}

	next(): void {
		if (this._currentIndex < this._flatImages.length - 1) {
			consoleObservableLogger.debug('>>> Entering next()');
			this._currentIndex++;
			this.updateCurrentImage();
			consoleObservableLogger.debug('<<< Exiting next()');
		}
	}

	/**
	 * Compute the current display scale when transitioning from 'fit' to numeric zoom.
	 */
	private _initZoomFromFit(): void {
		if (!this._elements) {
			consoleObservableLogger.debug('>>> Entering _initZoomFromFit()');
			consoleObservableLogger.debug('<<< Exiting _initZoomFromFit()');
			return;
		}
		const img = this._elements.mainImage;
		if (img.naturalWidth > 0) {
			this._zoomScale = img.clientWidth / img.naturalWidth;
		} else {
			consoleObservableLogger.debug(`_initZoomFromFit(): this._zoomScale → ${this._zoomScale}`);
			this._zoomScale = 1;
		}
	}

	/**
	 * Zoom in to the next predefined zoom level.
	 */
	private _zoomIn(): void {
		if (this._zoomScale === 'fit') {
			consoleObservableLogger.debug('>>> Entering _zoomIn()');
			consoleObservableLogger.debug('<<< Exiting _zoomIn()');
			this._initZoomFromFit();
		}
		const scale = this._zoomScale as number;
		let i = 0;
		for (; i < ZOOM_LEVELS.length; ++i) {
			if (ZOOM_LEVELS[i] > scale) {
				break;
			}
		}
		this._applyZoom(ZOOM_LEVELS[i] ?? MAX_SCALE);
	}

	/**
	 * Zoom out to the previous predefined zoom level.
	 */
	private _zoomOut(): void {
		if (this._zoomScale === 'fit') {
			consoleObservableLogger.debug('>>> Entering _zoomOut()');
			consoleObservableLogger.debug('<<< Exiting _zoomOut()');
			this._initZoomFromFit();
		}
		const scale = this._zoomScale as number;
		let i = ZOOM_LEVELS.length - 1;
		for (; i >= 0; --i) {
			if (ZOOM_LEVELS[i] < scale) {
				break;
			}
		}
		this._applyZoom(ZOOM_LEVELS[i] ?? MIN_SCALE);
	}

	/**
	 * Apply fit-to-container or numeric zoom with scroll-center preservation.
	 */
	private _applyZoom(newScale: ZoomScale): void {
		if (!this._elements) {
			consoleObservableLogger.debug(`>>> Entering _applyZoom(newScale=${newScale})`);
			consoleObservableLogger.debug(`<<< Exiting _applyZoom(newScale=${newScale})`);
			return;
		}

		const container = this._elements.mainImageContainer;
		const img = this._elements.mainImage;

		if (newScale === 'fit') {
			this._zoomScale = 'fit';
			img.classList.add('scale-to-fit');
			consoleObservableLogger.debug(`_applyZoom(newScale=${newScale}): this._zoomScale → ${this._zoomScale}`);
			img.classList.remove('pixelated');
			img.style.zoom = '';
			// Remove zoomed/overflow before scrollTo to avoid an expensive
			// synchronous ScrollLayer that blocks the main thread.
			const wasZoomed = container.classList.contains('zoomed');
			consoleObservableLogger.debug(`_applyZoom(newScale=${newScale}): wasZoomed → ${wasZoomed}`);
			container.classList.remove('zoomed');
			container.classList.remove('zoom-out');
			if (wasZoomed) {
				container.scrollTo(0, 0);
			}
		} else {
			const scale = clamp(newScale, MIN_SCALE, MAX_SCALE);
			consoleObservableLogger.debug(`_applyZoom(newScale=${newScale}): scale → ${scale}`);
			this._zoomScale = scale;

			// Capture scroll center ratio before changing zoom.
			const dx = container.scrollWidth > 0
				? (container.scrollLeft + container.clientWidth / 2) / container.scrollWidth
				: 0.5;
			const dy = container.scrollHeight > 0
				? (container.scrollTop + container.clientHeight / 2) / container.scrollHeight
				: 0.5;

			img.classList.remove('scale-to-fit');
			img.classList.toggle('pixelated', scale >= PIXELATION_THRESHOLD);
			img.style.zoom = String(scale);
			container.classList.add('zoomed');

			// Restore scroll center — works because setting img.style.zoom triggers
			// synchronous layout, so scrollWidth/scrollHeight reflect the new size.
			const newScrollX = container.scrollWidth * dx - container.clientWidth / 2;
			const newScrollY = container.scrollHeight * dy - container.clientHeight / 2;
			container.scrollTo(newScrollX, newScrollY);
		}
	}

	override focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		super.focus();
		this._elements?.root.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	override layout(dimension: Dimension): void {
		if (this._container) {
			consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
			this._container.style.width = `${dimension.width}px`;
			this._container.style.height = `${dimension.height}px`;
			consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
		}
	}
}
