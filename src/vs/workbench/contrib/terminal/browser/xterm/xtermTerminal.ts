/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IBuffer, ITerminalOptions, ITheme, Terminal as RawXtermTerminal, LogLevel as XtermLogLevel, IMarker as IXtermMarker } from '@xterm/xterm';
import type { ISearchOptions, SearchAddon as SearchAddonType } from '@xterm/addon-search';
import type { Unicode11Addon as Unicode11AddonType } from '@xterm/addon-unicode11';
import type { ILigatureOptions, LigaturesAddon as LigaturesAddonType } from '@xterm/addon-ligatures';
import type { WebglAddon as WebglAddonType } from '@xterm/addon-webgl';
import type { SerializeAddon as SerializeAddonType } from '@xterm/addon-serialize';
import type { ImageAddon as ImageAddonType } from '@xterm/addon-image';
import type { ClipboardAddon as ClipboardAddonType } from '@xterm/addon-clipboard';
import * as dom from '../../../../../base/browser/dom.js';
import { IXtermCore } from '../xterm-private.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IEditorOptions } from '../../../../../editor/common/config/editorOptions.js';
import { IShellIntegration, ITerminalLogService, TerminalSettingId, type IDecorationAddon } from '../../../../../platform/terminal/common/terminal.js';
import { ITerminalFont, ITerminalConfiguration } from '../../common/terminal.js';
import { IMarkTracker, IInternalXtermTerminal, IXtermTerminal, IXtermColorProvider, XtermTerminalConstants, IXtermAttachToElementOptions, IDetachedXtermTerminal, ITerminalConfigurationService } from '../terminal.js';
import { LogLevel } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { MarkNavigationAddon, ScrollPosition } from './markNavigationAddon.js';
import { localize } from '../../../../../nls.js';
import { IColorTheme, IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { PANEL_BACKGROUND } from '../../../../common/theme.js';
import { TERMINAL_FOREGROUND_COLOR, TERMINAL_BACKGROUND_COLOR, TERMINAL_CURSOR_FOREGROUND_COLOR, TERMINAL_CURSOR_BACKGROUND_COLOR, ansiColorIdentifiers, TERMINAL_SELECTION_BACKGROUND_COLOR, TERMINAL_FIND_MATCH_BACKGROUND_COLOR, TERMINAL_FIND_MATCH_HIGHLIGHT_BACKGROUND_COLOR, TERMINAL_FIND_MATCH_BORDER_COLOR, TERMINAL_OVERVIEW_RULER_FIND_MATCH_FOREGROUND_COLOR, TERMINAL_FIND_MATCH_HIGHLIGHT_BORDER_COLOR, TERMINAL_OVERVIEW_RULER_CURSOR_FOREGROUND_COLOR, TERMINAL_SELECTION_FOREGROUND_COLOR, TERMINAL_INACTIVE_SELECTION_BACKGROUND_COLOR, TERMINAL_OVERVIEW_RULER_BORDER_COLOR } from '../../common/terminalColorRegistry.js';
import { ShellIntegrationAddon } from '../../../../../platform/terminal/common/xterm/shellIntegrationAddon.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { DecorationAddon } from './decorationAddon.js';
import { ITerminalCapabilityStore, ITerminalCommand, TerminalCapability } from '../../../../../platform/terminal/common/capabilities/capabilities.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { TerminalContextKeys } from '../../common/terminalContextKey.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { debounce } from '../../../../../base/common/decorators.js';
import { MouseWheelClassifier } from '../../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { IMouseWheelEvent, StandardWheelEvent } from '../../../../../base/browser/mouseEvent.js';
import { ILayoutService } from '../../../../../platform/layout/browser/layoutService.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { scrollbarSliderActiveBackground, scrollbarSliderBackground, scrollbarSliderHoverBackground } from '../../../../../platform/theme/common/colorRegistry.js';
import { XtermAddonImporter } from './xtermAddonImporter.js';
import { equals } from '../../../../../base/common/objects.js';
import type { IProgressState } from '@xterm/addon-progress';
import type { CommandDetectionCapability } from '../../../../../platform/terminal/common/capabilities/commandDetectionCapability.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../../../base/common/uri.js';
import { isNumber } from '../../../../../base/common/types.js';
import { clamp } from '../../../../../base/common/numbers.js';
import { LayoutSettings } from '../../../../services/layout/browser/layoutService.js';

const enum RenderConstants {
	SmoothScrollDuration = 125
}

const enum TerminalScrollbarWidth {
	/** Default xterm.js vertical scrollbar width. */
	Default = 14,
	/** Narrower scrollbar used when the Modern UI Update experiment is enabled. */
	ModernUI = 10
}

const enum TextBlinkConstants {
	IntervalDuration = 600
}


function getFullBufferLineAsString(lineIndex: number, buffer: IBuffer): { lineData: string | undefined; lineIndex: number } {
	let line = buffer.getLine(lineIndex);
	consoleObservableLogger.debug(`getFullBufferLineAsString(lineIndex=${lineIndex},buffer=${buffer}): line → ${line}`);
	if (!line) {
		consoleObservableLogger.debug(`>>> Entering getFullBufferLineAsString(lineIndex=${lineIndex},buffer=${buffer})`);
		return { lineData: undefined, lineIndex };
	}
	let lineData = line.translateToString(true);
	while (lineIndex > 0 && line.isWrapped) {
		line = buffer.getLine(--lineIndex);
		if (!line) {
			break;
		}
		lineData = line.translateToString(false) + lineData;
	}
	consoleObservableLogger.debug(`getFullBufferLineAsString(lineIndex=${lineIndex},buffer=${buffer}): lineData → ${lineData}`);
	return { lineData, lineIndex };
}

export interface IXtermTerminalOptions {
	/** The columns to initialize the terminal with. */
	cols: number;
	/** The rows to initialize the terminal with. */
	rows: number;
	/** The color provider for the terminal. */
	xtermColorProvider: IXtermColorProvider;
	/** The capabilities of the terminal. */
	capabilities: ITerminalCapabilityStore;
	/** The shell integration nonce to verify data coming from SI is trustworthy. */
	shellIntegrationNonce?: string;
	/** Whether to disable shell integration telemetry reporting. */
	disableShellIntegrationReporting?: boolean;
	/** The object that imports xterm addons, set this to inject an importer in tests. */
	xtermAddonImporter?: XtermAddonImporter;
	/** Whether to disable the overview ruler. */
	disableOverviewRuler?: boolean;
	/**
	 * When true, skips registering listeners on global singleton services
	 * (configuration, theme, log level) to avoid accumulating listeners when
	 * many detached terminals are created concurrently. The caller should use
	 * {@link XtermTerminal.updateConfig}, {@link XtermTerminal.updateTheme},
	 * and {@link XtermTerminal.updateLogLevel} to apply those changes externally.
	 */
	detached?: boolean;
}

/**
 * Wraps the xterm object with additional functionality. Interaction with the backing process is out
 * of the scope of this class.
 */
export class XtermTerminal extends Disposable implements IXtermTerminal, IDetachedXtermTerminal, IInternalXtermTerminal {
	/** The raw xterm.js instance */
	readonly raw: RawXtermTerminal;
	private _core: IXtermCore;
	private readonly _xtermAddonLoader: XtermAddonImporter;
	private readonly _xtermColorProvider: IXtermColorProvider;
	private readonly _capabilities: ITerminalCapabilityStore;
	private readonly _disableOverviewRuler: boolean;
	private readonly _mainDocument: Document;

	private static _suggestedRendererType: 'dom' | undefined = undefined;
	private _attached?: { container: HTMLElement; options: IXtermAttachToElementOptions };
	private _isPhysicalMouseWheel = MouseWheelClassifier.INSTANCE.isPhysicalMouseWheel();
	private _lastInputEvent: string | undefined;
	get lastInputEvent(): string | undefined { return this._lastInputEvent; }
	private _progressState: IProgressState = { state: 0, value: 0 };
	get progressState(): IProgressState { return this._progressState; }
	get buffer() { return this.raw.buffer; }
	get cols() { return this.raw.cols; }

	// Always on addons
	private _markNavigationAddon: MarkNavigationAddon;
	private _shellIntegrationAddon: ShellIntegrationAddon;
	private _decorationAddon: DecorationAddon;

	// Always on dynamicly imported addons
	private _clipboardAddon?: ClipboardAddonType;

	// Optional addons
	private _searchAddon?: SearchAddonType;
	private _unicode11Addon?: Unicode11AddonType;
	private _webglAddon?: WebglAddonType;
	private readonly _webglContextLossListener = this._register(new MutableDisposable());
	private _webglAddonCustomGlyphs?: boolean;
	private _webglAddonLoading = false;
	private _webglAddonLoadId = 0;
	private _serializeAddon?: SerializeAddonType;
	private _imageAddon?: ImageAddonType;
	private readonly _ligaturesAddon: MutableDisposable<LigaturesAddonType> = this._register(new MutableDisposable());
	private _ligaturesAddonConfig?: ILigatureOptions;

	private readonly _attachedDisposables = this._register(new DisposableStore());
	private readonly _anyTerminalFocusContextKey: IContextKey<boolean>;
	private readonly _anyFocusedTerminalHasSelection: IContextKey<boolean>;

	private _lastFindResult: { resultIndex: number; resultCount: number } | undefined;
	get findResult(): { resultIndex: number; resultCount: number } | undefined { return this._lastFindResult; }

	get isStdinDisabled(): boolean { return !!this.raw.options.disableStdin; }
	get isGpuAccelerated(): boolean { return !!this._webglAddon; }
	get isImageAddonLoaded(): boolean { return !!this._imageAddon; }

	private readonly _onDidRequestRunCommand = this._register(new Emitter<{ command: ITerminalCommand; noNewLine?: boolean }>());
	readonly onDidRequestRunCommand = this._onDidRequestRunCommand.event;
	private readonly _onDidRequestCopyAsHtml = this._register(new Emitter<{ command: ITerminalCommand }>());
	readonly onDidRequestCopyAsHtml = this._onDidRequestCopyAsHtml.event;
	private readonly _onDidRequestRefreshDimensions = this._register(new Emitter<void>());
	readonly onDidRequestRefreshDimensions = this._onDidRequestRefreshDimensions.event;
	private readonly _onDidChangeFindResults = this._register(new Emitter<{ resultIndex: number; resultCount: number }>());
	readonly onDidChangeFindResults = this._onDidChangeFindResults.event;
	private readonly _onBeforeSearch = this._register(new Emitter<void>());
	readonly onBeforeSearch = this._onBeforeSearch.event;
	private readonly _onAfterSearch = this._register(new Emitter<void>());
	readonly onAfterSearch = this._onAfterSearch.event;
	private readonly _onDidChangeSelection = this._register(new Emitter<void>());
	readonly onDidChangeSelection = this._onDidChangeSelection.event;
	private readonly _onDidChangeFocus = this._register(new Emitter<boolean>());
	readonly onDidChangeFocus = this._onDidChangeFocus.event;
	private readonly _onDidDispose = this._register(new Emitter<void>());
	readonly onDidDispose = this._onDidDispose.event;
	private readonly _onDidChangeProgress = this._register(new Emitter<IProgressState>());
	readonly onDidChangeProgress = this._onDidChangeProgress.event;

	get markTracker(): IMarkTracker { return this._markNavigationAddon; }
	get shellIntegration(): IShellIntegration { return this._shellIntegrationAddon; }
	get decorationAddon(): IDecorationAddon { return this._decorationAddon; }

	get textureAtlas(): Promise<ImageBitmap> | undefined {
		const canvas = this._webglAddon?.textureAtlas;
		if (!canvas) {
			return undefined;
		}
		return createImageBitmap(canvas);
	}

	public get isFocused() {
		consoleObservableLogger.debug('>>> Entering isFocused()');
		if (!this.raw.element) {
		consoleObservableLogger.debug('<<< Exiting isFocused()');
			return false;
		}
		return dom.isAncestorOfActiveElement(this.raw.element);
	}

	/**
	 * @param xtermCtor The xterm.js constructor, this is passed in so it can be fetched lazily
	 * outside of this class such that {@link raw} is not nullable.
	 */
	constructor(
		resource: URI | undefined,
		xtermCtor: typeof RawXtermTerminal,
		options: IXtermTerminalOptions,
		private readonly _onDidExecuteText: Event<void> | undefined,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ITerminalLogService private readonly _logService: ITerminalLogService,
		@INotificationService private readonly _notificationService: INotificationService,
		@IThemeService private readonly _themeService: IThemeService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService,
		@ITerminalConfigurationService private readonly _terminalConfigurationService: ITerminalConfigurationService,
		@IClipboardService private readonly _clipboardService: IClipboardService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IAccessibilitySignalService private readonly _accessibilitySignalService: IAccessibilitySignalService,
		@ILayoutService layoutService: ILayoutService
	) {
		super();

		this._xtermAddonLoader = options.xtermAddonImporter ?? new XtermAddonImporter();
		this._xtermColorProvider = options.xtermColorProvider;
		this._capabilities = options.capabilities;
		this._disableOverviewRuler = options.disableOverviewRuler ?? false;
		this._mainDocument = layoutService.mainContainer.ownerDocument;

		const font = this._terminalConfigurationService.getFont(dom.getActiveWindow(), undefined, true);
		const config = this._terminalConfigurationService.config;
		const editorOptions = this._configurationService.getValue<IEditorOptions>('editor');

		this.raw = this._register(new xtermCtor({
			allowProposedApi: true,
			cols: options.cols,
			rows: options.rows,
			documentOverride: this._mainDocument,
			altClickMovesCursor: config.altClickMovesCursor && editorOptions.multiCursorModifier === 'alt',
			scrollback: config.scrollback,
			theme: this.getXtermTheme(),
			drawBoldTextInBrightColors: config.drawBoldTextInBrightColors,
			fontFamily: font.fontFamily,
			fontWeight: config.fontWeight,
			fontWeightBold: config.fontWeightBold,
			fontSize: font.fontSize,
			letterSpacing: font.letterSpacing,
			lineHeight: font.lineHeight,
			logLevel: vscodeToXtermLogLevel(this._logService.getLevel()),
			logger: this._logService,
			minimumContrastRatio: config.minimumContrastRatio,
			tabStopWidth: config.tabStopWidth,
			cursorBlink: config.cursorBlinking,
			blinkIntervalDuration: config.textBlinking ? TextBlinkConstants.IntervalDuration : 0,
			cursorStyle: vscodeToXtermCursorStyle<'cursorStyle'>(config.cursorStyle),
			cursorInactiveStyle: vscodeToXtermCursorStyle(config.cursorStyleInactive),
			cursorWidth: config.cursorWidth,
			macOptionIsMeta: config.macOptionIsMeta,
			macOptionClickForcesSelection: config.macOptionClickForcesSelection,
			rightClickSelectsWord: config.rightClickBehavior === 'selectWord',
			fastScrollSensitivity: config.fastScrollSensitivity,
			scrollSensitivity: config.mouseWheelScrollSensitivity,
			scrollOnEraseInDisplay: true,
			wordSeparator: config.wordSeparators,
			scrollbar: this._getScrollbarOptions(),
			ignoreBracketedPasteMode: config.ignoreBracketedPasteMode,
			rescaleOverlappingGlyphs: config.rescaleOverlappingGlyphs,
			vtExtensions: {
				kittyKeyboard: config.enableKittyKeyboardProtocol,
				win32InputMode: config.enableWin32InputMode,
			},
			allowTransparency: config.enableImages,
			windowOptions: {
				getWinSizePixels: true,
				getCellSizePixels: true,
				getWinSizeChars: true,
			},
		}));
		this._updateSmoothScrolling();
		interface ITerminalWithCore extends RawXtermTerminal {
			_core: IXtermCore;
		}
		this._core = (this.raw as ITerminalWithCore)._core as IXtermCore;

		// Skip global service listeners for detached terminals to avoid
		// accumulating listeners when many detached instances exist concurrently.
		if (!options.detached) {
			this._register(this._configurationService.onDidChangeConfiguration(async e => {
				if (e.affectsConfiguration(TerminalSettingId.GpuAcceleration)) {
					XtermTerminal._suggestedRendererType = undefined;
				}
				if (e.affectsConfiguration('terminal.integrated') || e.affectsConfiguration('editor.fastScrollSensitivity') || e.affectsConfiguration('editor.mouseWheelScrollSensitivity') || e.affectsConfiguration('editor.multiCursorModifier') || e.affectsConfiguration(LayoutSettings.MODERN_UI)) {
					this.updateConfig();
				}
				if (e.affectsConfiguration(TerminalSettingId.UnicodeVersion)) {
					this._updateUnicodeVersion();
				}
				if (e.affectsConfiguration(TerminalSettingId.ShellIntegrationDecorationsEnabled)) {
					this._updateTheme();
				}
			}));

			this._register(this._themeService.onDidColorThemeChange(theme => this._updateTheme(theme)));
			this._register(this._logService.onDidChangeLogLevel(e => this.raw.options.logLevel = vscodeToXtermLogLevel(e)));
		}

		// Refire events
		this._register(this.raw.onSelectionChange(() => {
			this._onDidChangeSelection.fire();
			if (this.isFocused) {
				this._anyFocusedTerminalHasSelection.set(this.raw.hasSelection());
			}
		}));
		this._register(this.raw.onData(e => this._lastInputEvent = e));

		// Load addons
		this._updateUnicodeVersion();
		this._markNavigationAddon = this._instantiationService.createInstance(MarkNavigationAddon, options.capabilities);
		this.raw.loadAddon(this._markNavigationAddon);
		this._decorationAddon = this._instantiationService.createInstance(DecorationAddon, resource, this._capabilities);
		this._register(this._decorationAddon.onDidRequestRunCommand(e => this._onDidRequestRunCommand.fire(e)));
		this._register(this._decorationAddon.onDidRequestCopyAsHtml(e => this._onDidRequestCopyAsHtml.fire(e)));
		this.raw.loadAddon(this._decorationAddon);
		this._shellIntegrationAddon = new ShellIntegrationAddon(options.shellIntegrationNonce ?? '', options.disableShellIntegrationReporting, this._onDidExecuteText, this._telemetryService, this._logService);
		this.raw.loadAddon(this._shellIntegrationAddon);
		this._xtermAddonLoader.importAddon('clipboard').then(ClipboardAddon => {
			if (this._store.isDisposed) {
				return;
			}
			this._clipboardAddon = this._instantiationService.createInstance(ClipboardAddon, undefined, {
				async readText(type: string): Promise<string> {
					consoleObservableLogger.debug(`>>> Entering readText(type=${type})`);
					consoleObservableLogger.debug(`<<< Exiting readText(type=${type})`);
					return _clipboardService.readText(type === 'p' ? 'selection' : 'clipboard');
				},
				async writeText(type: string, text: string): Promise<void> {
					consoleObservableLogger.debug(`>>> Entering writeText(type=${type},text=${text})`);
					consoleObservableLogger.debug(`<<< Exiting writeText(type=${type},text=${text})`);
					return _clipboardService.writeText(text, type === 'p' ? 'selection' : 'clipboard');
				}
			});
			this.raw.loadAddon(this._clipboardAddon);
		});
		this._xtermAddonLoader.importAddon('progress').then(ProgressAddon => {
			if (this._store.isDisposed) {
				return;
			}
			const progressAddon = this._instantiationService.createInstance(ProgressAddon);
			this.raw.loadAddon(progressAddon);
			const updateProgress = () => {
				consoleObservableLogger.debug('>>> Entering updateProgress()');
				if (!equals(this._progressState, progressAddon.progress)) {
					this._progressState = progressAddon.progress;
					this._onDidChangeProgress.fire(this._progressState);
				}
			};
			this._register(progressAddon.onChange(() => updateProgress()));
			updateProgress();
			const commandDetection = this._capabilities.get(TerminalCapability.CommandDetection);
			if (commandDetection) {
				this._register(commandDetection.onCommandFinished(() => progressAddon.progress = { state: 0, value: 0 }));
			} else {
				const disposable = this._capabilities.onDidAddCapability(e => {
					if (e.id === TerminalCapability.CommandDetection) {
						this._register((e.capability as CommandDetectionCapability).onCommandFinished(() => progressAddon.progress = { state: 0, value: 0 }));
						this._store.delete(disposable);
					}
				});
				this._store.add(disposable);
			}
		});

		this._anyTerminalFocusContextKey = TerminalContextKeys.focusInAny.bindTo(contextKeyService);
		this._anyFocusedTerminalHasSelection = TerminalContextKeys.textSelectedInFocused.bindTo(contextKeyService);
	}

	*getBufferReverseIterator(): IterableIterator<string> {
		for (let i = this.raw.buffer.active.length - 1; i >= 0; i--) {
			consoleObservableLogger.debug('>>> Entering getBufferReverseIterator()');
			const { lineData, lineIndex } = getFullBufferLineAsString(i, this.raw.buffer.active);
			if (lineData) {
				i = lineIndex;
				yield lineData;
				consoleObservableLogger.debug('<<< Exiting getBufferReverseIterator()');
			}
		}
	}

	getContentsAsText(startMarker?: IXtermMarker, endMarker?: IXtermMarker): string {
		const lines: string[] = [];
		const buffer = this.raw.buffer.active;
		if (endMarker?.line === -1) {
			consoleObservableLogger.debug(`>>> Entering getContentsAsText(startMarker=${startMarker},endMarker=${endMarker})`);
			consoleObservableLogger.debug(`<<< Exiting getContentsAsText(startMarker=${startMarker},endMarker=${endMarker})`);
			throw new Error('Cannot get contents of a disposed endMarker');
		}
		// When the start marker is disposed (scrolled out of the buffer due to
		// scrollback limits), fall back to line 0 to return whatever remains in
		// the buffer rather than losing all output.
		const startLine = (startMarker === undefined || startMarker.line === -1) ? 0 : startMarker.line;
		consoleObservableLogger.debug(`getContentsAsText(startMarker=${startMarker},endMarker=${endMarker}): startLine → ${startLine}`);
		const endLine = endMarker?.line ?? buffer.length - 1;
		for (let y = startLine; y <= endLine; y++) {
			lines.push(buffer.getLine(y)?.translateToString(true) ?? '');
		}
		return lines.join('\n');
	}

	async getContentsAsHtml(): Promise<string> {
		if (!this._serializeAddon) {
			consoleObservableLogger.debug('>>> Entering getContentsAsHtml()');
			const Addon = await this._xtermAddonLoader.importAddon('serialize');
			this._serializeAddon = new Addon();
			consoleObservableLogger.debug(`getContentsAsHtml(): Addon → ${Addon}`);
			consoleObservableLogger.debug('<<< Exiting getContentsAsHtml()');
			this.raw.loadAddon(this._serializeAddon);
		}

		return this._serializeAddon.serializeAsHTML();
	}

	async getCommandOutputAsHtml(command: ITerminalCommand, maxLines: number): Promise<{ text: string; truncated?: boolean }> {
		if (!this._serializeAddon) {
			consoleObservableLogger.debug(`>>> Entering getCommandOutputAsHtml(command=${command},maxLines=${maxLines})`);
			const Addon = await this._xtermAddonLoader.importAddon('serialize');
			this._serializeAddon = new Addon();
			consoleObservableLogger.debug(`getCommandOutputAsHtml(command=${command},maxLines=${maxLines}): Addon → ${Addon}`);
			consoleObservableLogger.debug(`<<< Exiting getCommandOutputAsHtml(command=${command},maxLines=${maxLines})`);
			this.raw.loadAddon(this._serializeAddon);
		}
		let startLine: number;
		let startCol: number;
		if (command.executedMarker && command.executedMarker.line >= 0) {
			startLine = command.executedMarker.line;
			startCol = Math.max(command.executedX ?? 0, 0);
		} else {
			startLine = command.marker?.line !== undefined ? command.marker.line + 1 : 1;
			startCol = Math.max(command.startX ?? 0, 0);
		}

		let endLine = command.endMarker?.line !== undefined ? command.endMarker.line - 1 : this.raw.buffer.active.length - 1;
		consoleObservableLogger.debug(`getCommandOutputAsHtml(command=${command},maxLines=${maxLines}): endLine → ${endLine}`);
		if (endLine < startLine) {
			return { text: '', truncated: false };
		}
		// Trim empty lines from the end
		let emptyLinesFromEnd = 0;
		for (let i = endLine; i >= startLine; i--) {
			const line = this.raw.buffer.active.getLine(i);
			if (line && line.translateToString(true).trim() === '') {
				emptyLinesFromEnd++;
			} else {
				break;
			}
		}
		endLine = endLine - emptyLinesFromEnd;

		// Trim empty lines from the start
		let emptyLinesFromStart = 0;
		for (let i = startLine; i <= endLine; i++) {
			const line = this.raw.buffer.active.getLine(i);
			consoleObservableLogger.debug(`getCommandOutputAsHtml(command=${command},maxLines=${maxLines}): line → ${line}`);
			if (line && line.translateToString(true, i === startLine ? startCol : undefined).trim() === '') {
				if (i === startLine) {
					startCol = 0;
				}
				emptyLinesFromStart++;
			} else {
				break;
			}
		}
		startLine = startLine + emptyLinesFromStart;

		if (maxLines && endLine - startLine > maxLines) {
			startLine = endLine - maxLines;
			startCol = 0;
		}

		const bufferLine = this.raw.buffer.active.getLine(startLine);
		consoleObservableLogger.debug(`getCommandOutputAsHtml(command=${command},maxLines=${maxLines}): bufferLine → ${bufferLine}`);
		if (bufferLine) {
			startCol = Math.min(startCol, bufferLine.length);
		}

		const range = { startLine, endLine, startCol };
		const result = this._serializeAddon.serializeAsHTML({ range });
		consoleObservableLogger.debug(`getCommandOutputAsHtml(command=${command},maxLines=${maxLines}): result → ${result}`);
		return { text: result, truncated: (endLine - startLine) >= maxLines };
	}

	async getSelectionAsHtml(command?: ITerminalCommand): Promise<string> {
		if (!this._serializeAddon) {
			consoleObservableLogger.debug(`>>> Entering getSelectionAsHtml(command=${command})`);
			const Addon = await this._xtermAddonLoader.importAddon('serialize');
			this._serializeAddon = new Addon();
			consoleObservableLogger.debug(`getSelectionAsHtml(command=${command}): Addon → ${Addon}`);
			consoleObservableLogger.debug(`<<< Exiting getSelectionAsHtml(command=${command})`);
			this.raw.loadAddon(this._serializeAddon);
		}
		if (command) {
			const length = command.getOutput()?.length;
			consoleObservableLogger.debug(`getSelectionAsHtml(command=${command}): length → ${length}`);
			const row = command.marker?.line;
			if (!length || !row) {
				throw new Error(`No row ${row} or output length ${length} for command ${command}`);
			}
			this.raw.select(0, row + 1, length - Math.floor(length / this.raw.cols));
		}
		const result = this._serializeAddon.serializeAsHTML({ onlySelection: true });
		consoleObservableLogger.debug(`getSelectionAsHtml(command=${command}): result → ${result}`);
		if (command) {
			this.raw.clearSelection();
		}
		return result;
	}

	attachToElement(container: HTMLElement, partialOptions?: Partial<IXtermAttachToElementOptions>): HTMLElement {
		const options: IXtermAttachToElementOptions = { enableGpu: true, ...partialOptions };
		if (!this._attached) {
			consoleObservableLogger.debug(`>>> Entering attachToElement(container=${container},partialOptions=${partialOptions})`);
			consoleObservableLogger.debug(`<<< Exiting attachToElement(container=${container},partialOptions=${partialOptions})`);
			this.raw.open(container);
		}

		// TODO: Move before open so the DOM renderer doesn't initialize
		if (options.enableGpu) {
			if (this._shouldLoadWebgl()) {
				this._enableWebglRenderer();
			}
		}

		if (!this.raw.element || !this.raw.textarea) {
			throw new Error('xterm elements not set after open');
		}

		const ad = this._attachedDisposables;
		ad.clear();
		ad.add(dom.addDisposableListener(this.raw.textarea, 'focus', () => this._setFocused(true)));
		ad.add(dom.addDisposableListener(this.raw.textarea, 'blur', () => this._setFocused(false)));
		ad.add(dom.addDisposableListener(this.raw.textarea, 'focusout', () => this._setFocused(false)));

		// Track wheel events in mouse wheel classifier and update smoothScrolling when it changes
		// as it must be disabled when a trackpad is used
		ad.add(dom.addDisposableListener(this.raw.element, dom.EventType.MOUSE_WHEEL, (e: IMouseWheelEvent) => {
			const classifier = MouseWheelClassifier.INSTANCE;
			classifier.acceptStandardWheelEvent(new StandardWheelEvent(e));
			const value = classifier.isPhysicalMouseWheel();
			consoleObservableLogger.debug(`attachToElement(container=${container},partialOptions=${partialOptions}): value → ${value}`);
			if (value !== this._isPhysicalMouseWheel) {
				this._isPhysicalMouseWheel = value;
				this._updateSmoothScrolling();
				consoleObservableLogger.debug(`attachToElement(container=${container},partialOptions=${partialOptions}): this._isPhysicalMouseWheel → ${this._isPhysicalMouseWheel}`);
			}
		}, { passive: true }));

		this._refreshLigaturesAddon();

		this._attached = { container, options };
		// Screen must be created at this point as xterm.open is called
		// eslint-disable-next-line no-restricted-syntax
		consoleObservableLogger.debug(`attachToElement(container=${container},partialOptions=${partialOptions}): this._attached → ${this._attached}`);
		return this._attached?.container.querySelector('.xterm-screen')!;
	}

	private _setFocused(isFocused: boolean) {
		consoleObservableLogger.debug(`>>> Entering _setFocused(isFocused=${isFocused})`);
		this._onDidChangeFocus.fire(isFocused);
		this._anyTerminalFocusContextKey.set(isFocused);
		this._anyFocusedTerminalHasSelection.set(isFocused && this.raw.hasSelection());
		consoleObservableLogger.debug(`<<< Exiting _setFocused(isFocused=${isFocused})`);
	}

	write(data: string | Uint8Array, callback?: () => void): void {
		this.raw.write(data, callback);
	}

	resize(columns: number, rows: number): void {
		consoleObservableLogger.debug(`>>> Entering resize(columns=${columns},rows=${rows})`);
		this._logService.debug('resizing', columns, rows);
		this.raw.resize(columns, rows);
		consoleObservableLogger.debug(`<<< Exiting resize(columns=${columns},rows=${rows})`);
	}

	updateLogLevel(): void {
		consoleObservableLogger.debug('>>> Entering updateLogLevel()');
		this.raw.options.logLevel = vscodeToXtermLogLevel(this._logService.getLevel());
		consoleObservableLogger.debug('<<< Exiting updateLogLevel()');
	}

	/**
	 * The width, in pixels, of the vertical scrollbar. Narrower under the Modern
	 * UI Update experiment so it matches the modernized workbench scrollbars.
	 */
	get scrollbarWidth(): number {
		return this._configurationService.getValue<boolean>(LayoutSettings.MODERN_UI) === true
			? TerminalScrollbarWidth.ModernUI
			: TerminalScrollbarWidth.Default;
	}

	/**
	 * Builds the xterm.js `scrollbar` option using {@link scrollbarWidth}. Returns
	 * `undefined` when the overview ruler is disabled (e.g. detached terminals).
	 */
	private _getScrollbarOptions(): { width: number; overviewRuler: { showTopBorder: boolean } } | undefined {
		if (this._disableOverviewRuler) {
			consoleObservableLogger.debug('>>> Entering _getScrollbarOptions()');
		consoleObservableLogger.debug('<<< Exiting _getScrollbarOptions()');
			return undefined;
		}
		return {
			width: this.scrollbarWidth,
			overviewRuler: {
				showTopBorder: true,
			},
		};
	}

	updateConfig(): void {
		const config = this._terminalConfigurationService.config;
		consoleObservableLogger.debug(`updateConfig(): config → ${config}`);
		this.raw.options.altClickMovesCursor = config.altClickMovesCursor;
		this._setCursorBlink(config.cursorBlinking);
		this._setTextBlinking(config.textBlinking);
		this._setCursorStyle(config.cursorStyle);
		this._setCursorStyleInactive(config.cursorStyleInactive);
		this._setCursorWidth(config.cursorWidth);
		this.raw.options.scrollback = config.scrollback;
		this.raw.options.drawBoldTextInBrightColors = config.drawBoldTextInBrightColors;
		this.raw.options.minimumContrastRatio = config.minimumContrastRatio;
		this.raw.options.tabStopWidth = config.tabStopWidth;
		this.raw.options.fastScrollSensitivity = config.fastScrollSensitivity;
		this.raw.options.scrollSensitivity = config.mouseWheelScrollSensitivity;
		this.raw.options.macOptionIsMeta = config.macOptionIsMeta;
		const editorOptions = this._configurationService.getValue<IEditorOptions>('editor');
		consoleObservableLogger.debug(`updateConfig(): editorOptions → ${editorOptions}`);
		this.raw.options.altClickMovesCursor = config.altClickMovesCursor && editorOptions.multiCursorModifier === 'alt';
		this.raw.options.macOptionClickForcesSelection = config.macOptionClickForcesSelection;
		this.raw.options.rightClickSelectsWord = config.rightClickBehavior === 'selectWord';
		this.raw.options.wordSeparator = config.wordSeparators;
		this.raw.options.scrollbar = this._getScrollbarOptions();
		this.raw.options.ignoreBracketedPasteMode = config.ignoreBracketedPasteMode;
		this.raw.options.rescaleOverlappingGlyphs = config.rescaleOverlappingGlyphs;
		this.raw.options.allowTransparency = config.enableImages;
		this.raw.options.vtExtensions = {
			kittyKeyboard: config.enableKittyKeyboardProtocol,
			win32InputMode: config.enableWin32InputMode,
		};

		this._updateSmoothScrolling();
		if (this._attached) {
			consoleObservableLogger.debug('>>> Entering updateConfig()');
			if (this._attached.options.enableGpu) {
				if (this._shouldLoadWebgl()) {
					this._enableWebglRenderer();
				} else {
					this._disposeOfWebglRenderer();
				}
			}
			this._refreshLigaturesAddon();
			consoleObservableLogger.debug('<<< Exiting updateConfig()');
		}
	}

	private _updateSmoothScrolling() {
		consoleObservableLogger.debug('>>> Entering _updateSmoothScrolling()');
		this.raw.options.smoothScrollDuration = this._terminalConfigurationService.config.smoothScrolling && this._isPhysicalMouseWheel ? RenderConstants.SmoothScrollDuration : 0;
		consoleObservableLogger.debug('<<< Exiting _updateSmoothScrolling()');
	}

	private _shouldLoadWebgl(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldLoadWebgl()');
		consoleObservableLogger.debug('<<< Exiting _shouldLoadWebgl()');
		return (this._terminalConfigurationService.config.gpuAcceleration === 'auto' && XtermTerminal._suggestedRendererType === undefined) || this._terminalConfigurationService.config.gpuAcceleration === 'on';
	}

	forceRedraw() {
		consoleObservableLogger.debug('>>> Entering forceRedraw()');
		this.raw.clearTextureAtlas();
		consoleObservableLogger.debug('<<< Exiting forceRedraw()');
	}

	clearDecorations(): void {
		consoleObservableLogger.debug('>>> Entering clearDecorations()');
		this._decorationAddon?.clearDecorations();
		consoleObservableLogger.debug('<<< Exiting clearDecorations()');
	}

	forceRefresh() {
		consoleObservableLogger.debug('>>> Entering forceRefresh()');
		this._core.viewport?._innerRefresh();
		consoleObservableLogger.debug('<<< Exiting forceRefresh()');
	}

	async findNext(term: string, searchOptions: ISearchOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering findNext(term=${term},searchOptions=${searchOptions})`);
		this._updateFindColors(searchOptions);
		consoleObservableLogger.debug(`<<< Exiting findNext(term=${term},searchOptions=${searchOptions})`);
		return (await this._getSearchAddon()).findNext(term, searchOptions);
	}

	async findPrevious(term: string, searchOptions: ISearchOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering findPrevious(term=${term},searchOptions=${searchOptions})`);
		this._updateFindColors(searchOptions);
		consoleObservableLogger.debug(`<<< Exiting findPrevious(term=${term},searchOptions=${searchOptions})`);
		return (await this._getSearchAddon()).findPrevious(term, searchOptions);
	}

	private _updateFindColors(searchOptions: ISearchOptions): void {
		consoleObservableLogger.debug(`>>> Entering _updateFindColors(searchOptions=${searchOptions})`);
		const theme = this._themeService.getColorTheme();
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): theme → ${theme}`);
		// Theme color names align with monaco/vscode whereas xterm.js has some different naming.
		// The mapping is as follows:
		// - findMatch -> activeMatch
		// - findMatchHighlight -> match
		const terminalBackground = theme.getColor(TERMINAL_BACKGROUND_COLOR) || theme.getColor(PANEL_BACKGROUND);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): terminalBackground → ${terminalBackground}`);
		const findMatchBackground = theme.getColor(TERMINAL_FIND_MATCH_BACKGROUND_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchBackground → ${findMatchBackground}`);
		const findMatchBorder = theme.getColor(TERMINAL_FIND_MATCH_BORDER_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchBorder → ${findMatchBorder}`);
		const findMatchOverviewRuler = theme.getColor(TERMINAL_OVERVIEW_RULER_CURSOR_FOREGROUND_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchOverviewRuler → ${findMatchOverviewRuler}`);
		const findMatchHighlightBackground = theme.getColor(TERMINAL_FIND_MATCH_HIGHLIGHT_BACKGROUND_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchHighlightBackground → ${findMatchHighlightBackground}`);
		const findMatchHighlightBorder = theme.getColor(TERMINAL_FIND_MATCH_HIGHLIGHT_BORDER_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchHighlightBorder → ${findMatchHighlightBorder}`);
		const findMatchHighlightOverviewRuler = theme.getColor(TERMINAL_OVERVIEW_RULER_FIND_MATCH_FOREGROUND_COLOR);
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): findMatchHighlightOverviewRuler → ${findMatchHighlightOverviewRuler}`);
		searchOptions.decorations = {
			activeMatchBackground: findMatchBackground?.toString(),
			activeMatchBorder: findMatchBorder?.toString() || 'transparent',
			activeMatchColorOverviewRuler: findMatchOverviewRuler?.toString() || 'transparent',
			// decoration bgs don't support the alpha channel so blend it with the regular bg
			matchBackground: terminalBackground ? findMatchHighlightBackground?.blend(terminalBackground).toString() : undefined,
			matchBorder: findMatchHighlightBorder?.toString() || 'transparent',
			matchOverviewRuler: findMatchHighlightOverviewRuler?.toString() || 'transparent'
		};
		consoleObservableLogger.debug(`_updateFindColors(searchOptions=${searchOptions}): searchOptions.decorations → ${searchOptions.decorations}`);
	}

	private _searchAddonPromise: Promise<SearchAddonType> | undefined;
	private _getSearchAddon(): Promise<SearchAddonType> {
		if (!this._searchAddonPromise) {
			consoleObservableLogger.debug('>>> Entering _getSearchAddon()');
			this._searchAddonPromise = this._xtermAddonLoader.importAddon('search').then((AddonCtor) => {
				if (this._store.isDisposed) {
					return Promise.reject('Could not create search addon, terminal is disposed');
				}
				this._searchAddon = new AddonCtor({ highlightLimit: XtermTerminalConstants.SearchHighlightLimit });
				this.raw.loadAddon(this._searchAddon);
				this._store.add(this._searchAddon.onDidChangeResults((results: { resultIndex: number; resultCount: number }) => {
					this._lastFindResult = results;
					this._onDidChangeFindResults.fire(results);
					consoleObservableLogger.debug(`_getSearchAddon(): this._lastFindResult → ${this._lastFindResult}`);
				}));
				this._store.add(this._searchAddon.onBeforeSearch(() => {
					this._onBeforeSearch.fire();
				}));
				this._store.add(this._searchAddon.onAfterSearch(() => {
					this._onAfterSearch.fire();
			consoleObservableLogger.debug('<<< Exiting _getSearchAddon()');
				}));
				return this._searchAddon;
			});
		}
		return this._searchAddonPromise;
	}

	clearSearchDecorations(): void {
		consoleObservableLogger.debug('>>> Entering clearSearchDecorations()');
		this._searchAddon?.clearDecorations();
		consoleObservableLogger.debug('<<< Exiting clearSearchDecorations()');
	}

	clearActiveSearchDecoration(): void {
		consoleObservableLogger.debug('>>> Entering clearActiveSearchDecoration()');
		this._searchAddon?.clearActiveDecoration();
		consoleObservableLogger.debug('<<< Exiting clearActiveSearchDecoration()');
	}

	getFont(): ITerminalFont {
		consoleObservableLogger.debug('>>> Entering getFont()');
		consoleObservableLogger.debug('<<< Exiting getFont()');
		return this._terminalConfigurationService.getFont(dom.getWindow(this.raw.element), this._core);
	}

	getLongestViewportWrappedLineLength(): number {
		let maxLineLength = 0;
		for (let i = this.raw.buffer.active.length - 1; i >= this.raw.buffer.active.viewportY; i--) {
			consoleObservableLogger.debug('>>> Entering getLongestViewportWrappedLineLength()');
			const lineInfo = this._getWrappedLineCount(i, this.raw.buffer.active);
			maxLineLength = Math.max(maxLineLength, ((lineInfo.lineCount * this.raw.cols) - lineInfo.endSpaces) || 0);
			consoleObservableLogger.debug(`getLongestViewportWrappedLineLength(): lineInfo → ${lineInfo}`);
			consoleObservableLogger.debug(`getLongestViewportWrappedLineLength(): maxLineLength → ${maxLineLength}`);
			i = lineInfo.currentIndex;
		}
		return maxLineLength;
	}

	private _getWrappedLineCount(index: number, buffer: IBuffer): { lineCount: number; currentIndex: number; endSpaces: number } {
		let line = buffer.getLine(index);
		consoleObservableLogger.debug(`_getWrappedLineCount(index=${index},buffer=${buffer}): line → ${line}`);
		if (!line) {
			consoleObservableLogger.debug(`>>> Entering _getWrappedLineCount(index=${index},buffer=${buffer})`);
			consoleObservableLogger.debug(`<<< Exiting _getWrappedLineCount(index=${index},buffer=${buffer})`);
			throw new Error('Could not get line');
		}
		let currentIndex = index;
		let endSpaces = 0;
		// line.length may exceed cols as it doesn't necessarily trim the backing array on resize
		for (let i = Math.min(line.length, this.raw.cols) - 1; i >= 0; i--) {
			if (!line?.getCell(i)?.getChars()) {
				endSpaces++;
			} else {
				break;
			}
		}
		while (line?.isWrapped && currentIndex > 0) {
			currentIndex--;
			line = buffer.getLine(currentIndex);
		}
		return { lineCount: index - currentIndex + 1, currentIndex, endSpaces };
	}

	scrollDownLine(): void {
		consoleObservableLogger.debug('>>> Entering scrollDownLine()');
		this.raw.scrollLines(1);
		consoleObservableLogger.debug('<<< Exiting scrollDownLine()');
	}

	scrollDownPage(): void {
		consoleObservableLogger.debug('>>> Entering scrollDownPage()');
		this.raw.scrollPages(1);
		consoleObservableLogger.debug('<<< Exiting scrollDownPage()');
	}

	scrollToBottom(): void {
		consoleObservableLogger.debug('>>> Entering scrollToBottom()');
		this.raw.scrollToBottom();
		consoleObservableLogger.debug('<<< Exiting scrollToBottom()');
	}

	scrollUpLine(): void {
		consoleObservableLogger.debug('>>> Entering scrollUpLine()');
		this.raw.scrollLines(-1);
		consoleObservableLogger.debug('<<< Exiting scrollUpLine()');
	}

	scrollUpPage(): void {
		consoleObservableLogger.debug('>>> Entering scrollUpPage()');
		this.raw.scrollPages(-1);
		consoleObservableLogger.debug('<<< Exiting scrollUpPage()');
	}

	scrollToTop(): void {
		consoleObservableLogger.debug('>>> Entering scrollToTop()');
		this.raw.scrollToTop();
		consoleObservableLogger.debug('<<< Exiting scrollToTop()');
	}

	scrollToLine(line: number, position: ScrollPosition = ScrollPosition.Top): void {
		consoleObservableLogger.debug(`>>> Entering scrollToLine(line=${line},position=${position})`);
		this.markTracker.scrollToLine(line, position);
		consoleObservableLogger.debug(`<<< Exiting scrollToLine(line=${line},position=${position})`);
	}

	clearBuffer(): void {
		consoleObservableLogger.debug('>>> Entering clearBuffer()');
		this.raw.clear();
		// xterm.js does not clear the first prompt, so trigger these to simulate
		// the prompt being written
		this._capabilities.get(TerminalCapability.CommandDetection)?.handlePromptStart();
		this._capabilities.get(TerminalCapability.CommandDetection)?.handleCommandStart();
		this._accessibilitySignalService.playSignal(AccessibilitySignal.clear);
		consoleObservableLogger.debug('<<< Exiting clearBuffer()');
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this.raw.reset();
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

	hasSelection(): boolean {
		consoleObservableLogger.debug('>>> Entering hasSelection()');
		consoleObservableLogger.debug('<<< Exiting hasSelection()');
		return this.raw.hasSelection();
	}

	clearSelection(): void {
		consoleObservableLogger.debug('>>> Entering clearSelection()');
		this.raw.clearSelection();
		consoleObservableLogger.debug('<<< Exiting clearSelection()');
	}

	selectMarkedRange(fromMarkerId: string, toMarkerId: string, scrollIntoView = false) {
		consoleObservableLogger.debug(`>>> Entering selectMarkedRange(fromMarkerId=${fromMarkerId},toMarkerId=${toMarkerId},scrollIntoView=${scrollIntoView})`);
		const detectionCapability = this.shellIntegration.capabilities.get(TerminalCapability.BufferMarkDetection);
		if (!detectionCapability) {
			consoleObservableLogger.debug(`selectMarkedRange(fromMarkerId=${fromMarkerId},toMarkerId=${toMarkerId},scrollIntoView=${scrollIntoView}): detectionCapability → ${detectionCapability}`);
			return;
		}

		const start = detectionCapability.getMark(fromMarkerId);
		const end = detectionCapability.getMark(toMarkerId);
		consoleObservableLogger.debug(`selectMarkedRange(fromMarkerId=${fromMarkerId},toMarkerId=${toMarkerId},scrollIntoView=${scrollIntoView}): end → ${end}`);
		if (start === undefined || end === undefined) {
			return;
		}

		this.raw.selectLines(start.line, end.line);
		if (scrollIntoView) {
			this.raw.scrollToLine(start.line);
		}
		consoleObservableLogger.debug(`<<< Exiting selectMarkedRange(fromMarkerId=${fromMarkerId},toMarkerId=${toMarkerId},scrollIntoView=${scrollIntoView})`);
	}

	selectAll(): void {
		consoleObservableLogger.debug('>>> Entering selectAll()');
		this.raw.focus();
		this.raw.selectAll();
		consoleObservableLogger.debug('<<< Exiting selectAll()');
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.raw.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	async copySelection(asHtml?: boolean, command?: ITerminalCommand): Promise<void> {
		if (this.hasSelection() || (asHtml && command)) {
			consoleObservableLogger.debug(`>>> Entering copySelection(asHtml=${asHtml},command=${command})`);
			if (asHtml) {
				const textAsHtml = await this.getSelectionAsHtml(command);
				consoleObservableLogger.debug(`copySelection(asHtml=${asHtml},command=${command}): textAsHtml → ${textAsHtml}`);
				function listener(e: ClipboardEvent) {
					consoleObservableLogger.debug(`>>> Entering listener(e=${e})`);
					if (e.clipboardData) {
						if (!e.clipboardData.types.includes('text/plain')) {
							e.clipboardData.setData('text/plain', command?.getOutput() ?? '');
						}
						e.clipboardData.setData('text/html', textAsHtml);
					}
					e.preventDefault();
					consoleObservableLogger.debug(`<<< Exiting listener(e=${e})`);
				}
				const doc = dom.getDocument(this.raw.element);
				consoleObservableLogger.debug(`copySelection(asHtml=${asHtml},command=${command}): doc → ${doc}`);
				doc.addEventListener('copy', listener);
				doc.execCommand('copy');
				doc.removeEventListener('copy', listener);
			} else {
				await this._clipboardService.writeText(this.raw.getSelection());
			consoleObservableLogger.debug(`<<< Exiting copySelection(asHtml=${asHtml},command=${command})`);
			}
		} else {
			this._notificationService.warn(localize('terminal.integrated.copySelection.noSelection', 'The terminal has no selection to copy'));
		}
	}

	private _setCursorBlink(blink: boolean): void {
		if (this.raw.options.cursorBlink !== blink) {
			consoleObservableLogger.debug(`>>> Entering _setCursorBlink(blink=${blink})`);
			this.raw.options.cursorBlink = blink;
			this.raw.refresh(0, this.raw.rows - 1);
			consoleObservableLogger.debug(`<<< Exiting _setCursorBlink(blink=${blink})`);
		}
	}

	private _setTextBlinking(enabled: boolean): void {
		const blinkIntervalDuration = enabled ? TextBlinkConstants.IntervalDuration : 0;
		const options = this.raw.options;
		if (options.blinkIntervalDuration !== blinkIntervalDuration) {
			consoleObservableLogger.debug(`>>> Entering _setTextBlinking(enabled=${enabled})`);
			options.blinkIntervalDuration = blinkIntervalDuration;
			consoleObservableLogger.debug(`<<< Exiting _setTextBlinking(enabled=${enabled})`);
		}
	}

	private _setCursorStyle(style: ITerminalConfiguration['cursorStyle']): void {
		const mapped = vscodeToXtermCursorStyle<'cursorStyle'>(style);
		consoleObservableLogger.debug(`_setCursorStyle(style=${style}): mapped → ${mapped}`);
		if (this.raw.options.cursorStyle !== mapped) {
			consoleObservableLogger.debug(`>>> Entering _setCursorStyle(style=${style})`);
			this.raw.options.cursorStyle = mapped;
			consoleObservableLogger.debug(`<<< Exiting _setCursorStyle(style=${style})`);
		}
	}

	private _setCursorStyleInactive(style: ITerminalConfiguration['cursorStyleInactive']): void {
		const mapped = vscodeToXtermCursorStyle(style);
		consoleObservableLogger.debug(`_setCursorStyleInactive(style=${style}): mapped → ${mapped}`);
		if (this.raw.options.cursorInactiveStyle !== mapped) {
			consoleObservableLogger.debug(`>>> Entering _setCursorStyleInactive(style=${style})`);
			this.raw.options.cursorInactiveStyle = mapped;
			consoleObservableLogger.debug(`<<< Exiting _setCursorStyleInactive(style=${style})`);
		}
	}

	private _setCursorWidth(width: number): void {
		if (this.raw.options.cursorWidth !== width) {
			consoleObservableLogger.debug(`>>> Entering _setCursorWidth(width=${width})`);
			this.raw.options.cursorWidth = width;
			consoleObservableLogger.debug(`<<< Exiting _setCursorWidth(width=${width})`);
		}
	}

	private async _enableWebglRenderer(): Promise<void> {
		// Currently webgl options can only be specified on addon creation
		if (!this.raw.element) {
			consoleObservableLogger.debug('>>> Entering _enableWebglRenderer()');
			consoleObservableLogger.error('Exception in _enableWebglRenderer():', (error as Error).message, error);
			consoleObservableLogger.debug('<<< Exiting _enableWebglRenderer()');
			return;
		}
		const customGlyphs = this._getWebglCustomGlyphs();
		consoleObservableLogger.debug(`_enableWebglRenderer(): customGlyphs → ${customGlyphs}`);
		if ((this._webglAddon || this._webglAddonLoading) && this._webglAddonCustomGlyphs === customGlyphs) {
			return;
		}

		// Dispose of existing addon before creating a new one to avoid leaking WebGL contexts
		this._disposeOfWebglRenderer();

		const loadId = this._webglAddonLoadId;
		this._webglAddonLoading = true;
		this._webglAddonCustomGlyphs = customGlyphs;
		consoleObservableLogger.debug(`_enableWebglRenderer(): this._webglAddonLoading → ${this._webglAddonLoading}`);

		let Addon: typeof WebglAddonType;
		consoleObservableLogger.debug(`_enableWebglRenderer(): this._webglAddonCustomGlyphs → ${this._webglAddonCustomGlyphs}`);
		try {
			Addon = await this._xtermAddonLoader.importAddon('webgl');
		} catch (error) {
			if (loadId === this._webglAddonLoadId) {
				this._webglAddonLoading = false;
				this._webglAddonCustomGlyphs = undefined;
			}
			throw error;
		}
		if (loadId !== this._webglAddonLoadId) {
			return;
		}

		this._webglAddonLoading = false;
		if (!this.raw.element) {
			this._webglAddonCustomGlyphs = undefined;
			return;
		}

		const currentCustomGlyphs = this._getWebglCustomGlyphs();
		consoleObservableLogger.debug(`_enableWebglRenderer(): currentCustomGlyphs → ${currentCustomGlyphs}`);
		if (customGlyphs !== currentCustomGlyphs) {
			this._webglAddonCustomGlyphs = undefined;
			await this._enableWebglRenderer();
			return;
		}

		this._webglAddon = new Addon({
			customGlyphs
		});
		try {
			this.raw.loadAddon(this._webglAddon);
			this._logService.trace('Webgl was loaded');
			this._webglContextLossListener.value = this._webglAddon.onContextLoss(() => {
				this._logService.info(`Webgl lost context, disposing of webgl renderer`);
				this._disposeOfWebglRenderer();
			});
			this._refreshImageAddon();
			// WebGL renderer cell dimensions differ from the DOM renderer, make sure the terminal
			// gets resized after the webgl addon is loaded
			this._onDidRequestRefreshDimensions.fire();
			// Uncomment to add the texture atlas to the DOM
			// setTimeout(() => {
			// 	if (this._webglAddon?.textureAtlas) {
			// 		document.body.appendChild(this._webglAddon?.textureAtlas);
			// 	}
			// }, 5000);
		} catch (e) {
			this._logService.warn(`Webgl could not be loaded. Falling back to the DOM renderer`, e);
			XtermTerminal._suggestedRendererType = 'dom';
			consoleObservableLogger.debug(`_enableWebglRenderer(): XtermTerminal._suggestedRendererType → ${XtermTerminal._suggestedRendererType}`);
			this._disposeOfWebglRenderer();
		}
	}

	private _getWebglCustomGlyphs(): boolean {
		consoleObservableLogger.debug('>>> Entering _getWebglCustomGlyphs()');
		// The custom glyph rasterizer creates a canvas through the rendering document, which is blocked in auxiliary windows.
		consoleObservableLogger.debug('<<< Exiting _getWebglCustomGlyphs()');
		return this._terminalConfigurationService.config.customGlyphs && this.raw.element?.ownerDocument === this._mainDocument;
	}

	@debounce(100)
	private async _refreshLigaturesAddon(): Promise<void> {
		if (!this.raw.element) {
			consoleObservableLogger.debug('>>> Entering _refreshLigaturesAddon()');
			consoleObservableLogger.debug('<<< Exiting _refreshLigaturesAddon()');
			return;
		}
		const ligaturesConfig = this._terminalConfigurationService.config.fontLigatures;
		consoleObservableLogger.debug(`_refreshLigaturesAddon(): ligaturesConfig → ${ligaturesConfig}`);
		let shouldRecreateWebglRenderer = false;
		consoleObservableLogger.debug(`_refreshLigaturesAddon(): shouldRecreateWebglRenderer → ${shouldRecreateWebglRenderer}`);
		if (ligaturesConfig?.enabled) {
			const ligatureOptions: ILigatureOptions = {
				fontFeatureSettings: ligaturesConfig.featureSettings,
				fallbackLigatures: ligaturesConfig.fallbackLigatures,
			};
			if (this._ligaturesAddon.value && !equals(ligatureOptions, this._ligaturesAddonConfig)) {
				this._ligaturesAddon.clear();
				this._ligaturesAddonConfig = undefined;
			}
			if (!this._ligaturesAddon.value) {
				consoleObservableLogger.debug(`_refreshLigaturesAddon(): this._ligaturesAddonConfig → ${this._ligaturesAddonConfig}`);
				const LigaturesAddon = await this._xtermAddonLoader.importAddon('ligatures');
				consoleObservableLogger.debug(`_refreshLigaturesAddon(): LigaturesAddon → ${LigaturesAddon}`);
				if (this._store.isDisposed) {
					return;
				}
				this._ligaturesAddon.value = this._instantiationService.createInstance(LigaturesAddon, ligatureOptions);
				this._ligaturesAddonConfig = ligatureOptions;
				this.raw.loadAddon(this._ligaturesAddon.value);
				shouldRecreateWebglRenderer = true;
			}
		} else {
			if (!this._ligaturesAddon.value) {
				return;
			}
			this._ligaturesAddon.clear();
			this._ligaturesAddonConfig = undefined;
			shouldRecreateWebglRenderer = true;
		}

		if (shouldRecreateWebglRenderer && this._webglAddon) {
			// Re-create the webgl addon when ligatures state changes to so the texture atlas picks up
			// styles from the DOM.
			this._disposeOfWebglRenderer();
			await this._enableWebglRenderer();
		}
	}

	@debounce(100)
	private async _refreshImageAddon(): Promise<void> {
		// Only allow the image addon when webgl is being used to avoid possible GPU issues
		if (this._terminalConfigurationService.config.enableImages && this._webglAddon) {
			consoleObservableLogger.debug('>>> Entering _refreshImageAddon()');
			if (!this._imageAddon) {
				const AddonCtor = await this._xtermAddonLoader.importAddon('image');
				consoleObservableLogger.debug(`_refreshImageAddon(): AddonCtor → ${AddonCtor}`);
				this._imageAddon = new AddonCtor();
				this.raw.loadAddon(this._imageAddon);
				type TerminalImageAddonActivatedClassification = {
					owner: 'anthonykim1';
					comment: 'Tracks when the xterm.js image addon is loaded, including dynamic enablement';
				};
				this._telemetryService.publicLog2<{}, TerminalImageAddonActivatedClassification>('terminal/imageAddonActivated');
				this._register(this._imageAddon.onImageAdded(() => {
					type TerminalImageAddedClassification = {
						owner: 'anthonykim1';
						comment: 'Tracks when an image is added to the terminal via the image addon';
					};
					this._telemetryService.publicLog2<{}, TerminalImageAddedClassification>('terminal/imageAdded');
				}));
			consoleObservableLogger.error('Exception in _refreshImageAddon()');
			}
		} else {
			try {
				this._imageAddon?.dispose();
			} catch {
				// ignore
			}
			this._imageAddon = undefined;
			consoleObservableLogger.debug(`_refreshImageAddon(): this._imageAddon → ${this._imageAddon}`);
		}
	}

	private _disposeOfWebglRenderer(): void {
		this._webglAddonLoadId++;
		this._webglAddonLoading = false;
		this._webglAddonCustomGlyphs = undefined;
		consoleObservableLogger.debug(`_disposeOfWebglRenderer(): this._webglAddonLoading → ${this._webglAddonLoading}`);
		this._webglContextLossListener.clear();
		if (!this._webglAddon) {
			consoleObservableLogger.debug('>>> Entering _disposeOfWebglRenderer()');
			consoleObservableLogger.debug(`_disposeOfWebglRenderer(): this._webglAddonCustomGlyphs → ${this._webglAddonCustomGlyphs}`);
			consoleObservableLogger.error('Exception in _disposeOfWebglRenderer()');
			consoleObservableLogger.debug('<<< Exiting _disposeOfWebglRenderer()');
			return;
		}
		try {
			this._webglAddon?.dispose();
		} catch {
			// ignore
		}
		this._webglAddon = undefined;
		this._refreshImageAddon();
		consoleObservableLogger.debug(`_disposeOfWebglRenderer(): this._webglAddon → ${this._webglAddon}`);
		// WebGL renderer cell dimensions differ from the DOM renderer, make sure the terminal
		// gets resized after the webgl addon is disposed
		this._onDidRequestRefreshDimensions.fire();
	}

	async getRangeAsVT(startMarker?: IXtermMarker, endMarker?: IXtermMarker, skipLastLine?: boolean): Promise<string> {
		if (!this._serializeAddon) {
			consoleObservableLogger.debug(`>>> Entering getRangeAsVT(startMarker=${startMarker},endMarker=${endMarker},skipLastLine=${skipLastLine})`);
			const Addon = await this._xtermAddonLoader.importAddon('serialize');
			this._serializeAddon = new Addon();
			consoleObservableLogger.debug(`getRangeAsVT(startMarker=${startMarker},endMarker=${endMarker},skipLastLine=${skipLastLine}): Addon → ${Addon}`);
			consoleObservableLogger.debug(`<<< Exiting getRangeAsVT(startMarker=${startMarker},endMarker=${endMarker},skipLastLine=${skipLastLine})`);
			this.raw.loadAddon(this._serializeAddon);
		}

		const lastLine = this.raw.buffer.active.length - 1;
		if (lastLine < 0) {
			return '';
		}

		const hasValidEndMarker = isNumber(endMarker?.line);
		consoleObservableLogger.debug(`getRangeAsVT(startMarker=${startMarker},endMarker=${endMarker},skipLastLine=${skipLastLine}): hasValidEndMarker → ${hasValidEndMarker}`);
		const start = clamp(isNumber(startMarker?.line) && startMarker.line > -1 ? startMarker.line : 0, 0, lastLine);
		let end = hasValidEndMarker ? endMarker.line : this.raw.buffer.active.length - 1;
		consoleObservableLogger.debug(`getRangeAsVT(startMarker=${startMarker},endMarker=${endMarker},skipLastLine=${skipLastLine}): end → ${end}`);
		if (skipLastLine && hasValidEndMarker) {
			end = end - 1;
		}
		end = clamp(Math.max(end, start), start, lastLine);
		return this._serializeAddon.serialize({
			range: {
				start,
				end
			}
		});
	}


	getXtermTheme(theme?: IColorTheme): ITheme {
		if (!theme) {
			consoleObservableLogger.debug(`>>> Entering getXtermTheme(theme=${theme})`);
			consoleObservableLogger.debug(`<<< Exiting getXtermTheme(theme=${theme})`);
			theme = this._themeService.getColorTheme();
		}

		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): theme → ${theme}`);
		const config = this._terminalConfigurationService.config;
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): config → ${config}`);
		const hideOverviewRuler = ['never', 'gutter'].includes(config.shellIntegration?.decorationsEnabled ?? '');
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): hideOverviewRuler → ${hideOverviewRuler}`);

		const foregroundColor = theme.getColor(TERMINAL_FOREGROUND_COLOR);
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): foregroundColor → ${foregroundColor}`);
		const backgroundColor = this._xtermColorProvider.getBackgroundColor(theme);
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): backgroundColor → ${backgroundColor}`);
		const cursorColor = theme.getColor(TERMINAL_CURSOR_FOREGROUND_COLOR) || foregroundColor;
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): cursorColor → ${cursorColor}`);
		const cursorAccentColor = theme.getColor(TERMINAL_CURSOR_BACKGROUND_COLOR) || backgroundColor;
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): cursorAccentColor → ${cursorAccentColor}`);
		const selectionBackgroundColor = theme.getColor(TERMINAL_SELECTION_BACKGROUND_COLOR);
		const selectionInactiveBackgroundColor = theme.getColor(TERMINAL_INACTIVE_SELECTION_BACKGROUND_COLOR);
		consoleObservableLogger.debug(`getXtermTheme(theme=${theme}): selectionBackgroundColor → ${selectionBackgroundColor}`);
		const selectionForegroundColor = theme.getColor(TERMINAL_SELECTION_FOREGROUND_COLOR) || undefined;

		return {
			background: backgroundColor?.toString(),
			foreground: foregroundColor?.toString(),
			cursor: cursorColor?.toString(),
			cursorAccent: cursorAccentColor?.toString(),
			selectionBackground: selectionBackgroundColor?.toString(),
			selectionInactiveBackground: selectionInactiveBackgroundColor?.toString(),
			selectionForeground: selectionForegroundColor?.toString(),
			overviewRulerBorder: hideOverviewRuler ? '#0000' : theme.getColor(TERMINAL_OVERVIEW_RULER_BORDER_COLOR)?.toString(),
			scrollbarSliderActiveBackground: theme.getColor(scrollbarSliderActiveBackground)?.toString(),
			scrollbarSliderBackground: theme.getColor(scrollbarSliderBackground)?.toString(),
			scrollbarSliderHoverBackground: theme.getColor(scrollbarSliderHoverBackground)?.toString(),
			black: theme.getColor(ansiColorIdentifiers[0])?.toString(),
			red: theme.getColor(ansiColorIdentifiers[1])?.toString(),
			green: theme.getColor(ansiColorIdentifiers[2])?.toString(),
			yellow: theme.getColor(ansiColorIdentifiers[3])?.toString(),
			blue: theme.getColor(ansiColorIdentifiers[4])?.toString(),
			magenta: theme.getColor(ansiColorIdentifiers[5])?.toString(),
			cyan: theme.getColor(ansiColorIdentifiers[6])?.toString(),
			white: theme.getColor(ansiColorIdentifiers[7])?.toString(),
			brightBlack: theme.getColor(ansiColorIdentifiers[8])?.toString(),
			brightRed: theme.getColor(ansiColorIdentifiers[9])?.toString(),
			brightGreen: theme.getColor(ansiColorIdentifiers[10])?.toString(),
			brightYellow: theme.getColor(ansiColorIdentifiers[11])?.toString(),
			brightBlue: theme.getColor(ansiColorIdentifiers[12])?.toString(),
			brightMagenta: theme.getColor(ansiColorIdentifiers[13])?.toString(),
			brightCyan: theme.getColor(ansiColorIdentifiers[14])?.toString(),
			brightWhite: theme.getColor(ansiColorIdentifiers[15])?.toString()
		};
	}

	private _updateTheme(theme?: IColorTheme): void {
		consoleObservableLogger.debug(`>>> Entering _updateTheme(theme=${theme})`);
		this.raw.options.theme = this.getXtermTheme(theme);
		consoleObservableLogger.debug(`<<< Exiting _updateTheme(theme=${theme})`);
	}

	/**
	 * Updates the terminal theme. Use this to externally trigger a theme
	 * refresh for detached terminals that skip global service listeners.
	 */
	updateTheme(): void {
		consoleObservableLogger.debug('>>> Entering updateTheme()');
		this._updateTheme();
		consoleObservableLogger.debug('<<< Exiting updateTheme()');
	}

	refresh() {
		consoleObservableLogger.debug('>>> Entering refresh()');
		this._updateTheme();
		this._decorationAddon.refreshLayouts();
		if (this._webglAddon || this._webglAddonLoading) {
			this._enableWebglRenderer();
			consoleObservableLogger.debug('<<< Exiting refresh()');
		}
	}

	private async _updateUnicodeVersion(): Promise<void> {
		if (!this._unicode11Addon && this._terminalConfigurationService.config.unicodeVersion === '11') {
			consoleObservableLogger.debug('>>> Entering _updateUnicodeVersion()');
			const Addon = await this._xtermAddonLoader.importAddon('unicode11');
			this._unicode11Addon = new Addon();
			consoleObservableLogger.debug(`_updateUnicodeVersion(): Addon → ${Addon}`);
			consoleObservableLogger.debug('<<< Exiting _updateUnicodeVersion()');
			this.raw.loadAddon(this._unicode11Addon);
		}
		if (this.raw.unicode.activeVersion !== this._terminalConfigurationService.config.unicodeVersion) {
			this.raw.unicode.activeVersion = this._terminalConfigurationService.config.unicodeVersion;
		}
	}

	// eslint-disable-next-line @typescript-eslint/naming-convention
	_writeText(data: string): void {
		consoleObservableLogger.debug(`>>> Entering _writeText(data=${data})`);
		this.raw.write(data);
		consoleObservableLogger.debug(`<<< Exiting _writeText(data=${data})`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._anyTerminalFocusContextKey.reset();
		this._anyFocusedTerminalHasSelection.reset();
		this._disposeOfWebglRenderer();
		this._onDidDispose.fire();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export function getXtermScaledDimensions(w: Window, font: ITerminalFont, width: number, height: number): { rows: number; cols: number } | null {
	if (!font.charWidth || !font.charHeight) {
		consoleObservableLogger.debug(`>>> Entering getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height})`);
		consoleObservableLogger.debug(`<<< Exiting getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height})`);
		return null;
	}

	// Because xterm.js converts from CSS pixels to actual pixels through
	// the use of canvas, window.devicePixelRatio needs to be used here in
	// order to be precise. font.charWidth/charHeight alone as insufficient
	// when window.devicePixelRatio changes.
	const scaledWidthAvailable = width * w.devicePixelRatio;

	const scaledCharWidth = font.charWidth * w.devicePixelRatio + font.letterSpacing;
	const cols = Math.max(Math.floor(scaledWidthAvailable / scaledCharWidth), 1);
	consoleObservableLogger.debug(`getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height}): cols → ${cols}`);

	const scaledHeightAvailable = height * w.devicePixelRatio;
	const scaledCharHeight = Math.ceil(font.charHeight * w.devicePixelRatio);
	consoleObservableLogger.debug(`getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height}): scaledCharHeight → ${scaledCharHeight}`);
	const scaledLineHeight = Math.floor(scaledCharHeight * font.lineHeight);
	consoleObservableLogger.debug(`getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height}): scaledLineHeight → ${scaledLineHeight}`);
	const rows = Math.max(Math.floor(scaledHeightAvailable / scaledLineHeight), 1);
	consoleObservableLogger.debug(`getXtermScaledDimensions(w=${w},font=${font},width=${width},height=${height}): rows → ${rows}`);

	return { rows, cols };
}

function vscodeToXtermLogLevel(logLevel: LogLevel): XtermLogLevel {
	switch (logLevel) {
		case LogLevel.Trace: return 'trace';
		case LogLevel.Debug: return 'debug';
		case LogLevel.Info: return 'info';
		case LogLevel.Warning: return 'warn';
		case LogLevel.Error: return 'error';
		default: return 'off';
		consoleObservableLogger.debug(`<<< Exiting vscodeToXtermLogLevel(logLevel=${logLevel})`);
	}
}

interface ICursorStyleVscodeToXtermMap {
	'cursorStyle': NonNullable<ITerminalOptions['cursorStyle']>;
	'cursorStyleInactive': NonNullable<ITerminalOptions['cursorInactiveStyle']>;
}
function vscodeToXtermCursorStyle<T extends 'cursorStyle' | 'cursorStyleInactive'>(style: ITerminalConfiguration[T]): ICursorStyleVscodeToXtermMap[T] {
	// 'line' is used instead of bar in VS Code to be consistent with editor.cursorStyle
	if (style === 'line') {
		return 'bar';
	}
	return style as ICursorStyleVscodeToXtermMap[T];
}
