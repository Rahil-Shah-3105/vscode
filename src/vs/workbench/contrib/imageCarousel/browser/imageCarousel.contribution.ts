/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/imageCarousel.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize, localize2 } from '../../../../nls.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import { EditorExtensions, IEditorFactoryRegistry, IEditorSerializer } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { ImageCarouselEditor } from './imageCarouselEditor.js';
import { ImageCarouselEditorInput } from './imageCarouselEditorInput.js';
import { ICarouselImage, IImageCarouselCollection } from './imageCarouselTypes.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { ExplorerFolderContext } from '../../files/common/files.js';
import { IExplorerService } from '../../files/browser/files.js';
import { ResourceContextKey } from '../../../common/contextkeys.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { getMediaMime } from '../../../../base/common/mime.js';
import { URI } from '../../../../base/common/uri.js';
import { basename, dirname, extname } from '../../../../base/common/resources.js';
import { ResourceSet } from '../../../../base/common/map.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';

// --- Configuration ---

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'imageCarousel',
	title: localize('imageCarouselConfigurationTitle', "Images Preview"),
	type: 'object',
	properties: {
		'imageCarousel.explorerContextMenu.enabled': {
			type: 'boolean',
			default: true,
			markdownDescription: localize('imageCarousel.explorerContextMenu.enabled', "Controls whether the **Open in Images Preview** option appears in the Explorer context menu."),
			tags: ['experimental'],
		},
		'imageCarousel.chat.enabled': {
			type: 'boolean',
			default: true,
			description: localize('imageCarousel.chat.enabled', "Controls whether clicking an image attachment in chat opens the Images Preview viewer."),
		},
	}
});

// --- Editor Pane Registration ---

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
	EditorPaneDescriptor.create(
		ImageCarouselEditor,
		ImageCarouselEditor.ID,
		localize('imageCarouselEditor', "Images Preview")
	),
	[
		new SyncDescriptor(ImageCarouselEditorInput)
	]
);

// --- Serializer ---

class ImageCarouselEditorInputSerializer implements IEditorSerializer {
	canSerialize(): boolean {
		consoleObservableLogger.debug('>>> Entering canSerialize()');
		consoleObservableLogger.debug('<<< Exiting canSerialize()');
		return false;
	}

	serialize(): string | undefined {
		consoleObservableLogger.debug('>>> Entering serialize()');
		consoleObservableLogger.debug('<<< Exiting serialize()');
		return undefined;
	}

	deserialize(): ImageCarouselEditorInput | undefined {
		consoleObservableLogger.debug('>>> Entering deserialize()');
		consoleObservableLogger.debug('<<< Exiting deserialize()');
		return undefined;
	}
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory)
	.registerEditorSerializer(ImageCarouselEditorInput.ID, ImageCarouselEditorInputSerializer);

// --- Args Types ---

interface IOpenCarouselCollectionArgs {
	readonly collection: IImageCarouselCollection;
	readonly startIndex: number;
}

interface IOpenCarouselSingleImageArgs {
	readonly name: string;
	readonly mimeType: string;
	readonly data: Uint8Array;
	readonly title?: string;
}

function isCollectionArgs(args: unknown): args is IOpenCarouselCollectionArgs {
	consoleObservableLogger.debug(`>>> Entering isCollectionArgs(args=${args})`);
	consoleObservableLogger.debug(`<<< Exiting isCollectionArgs(args=${args})`);
	return typeof args === 'object' && args !== null
		&& typeof (args as IOpenCarouselCollectionArgs).collection === 'object'
		&& typeof (args as IOpenCarouselCollectionArgs).startIndex === 'number';
}

function isSingleImageArgs(args: unknown): args is IOpenCarouselSingleImageArgs {
	consoleObservableLogger.debug(`>>> Entering isSingleImageArgs(args=${args})`);
	consoleObservableLogger.debug(`<<< Exiting isSingleImageArgs(args=${args})`);
	return typeof args === 'object' && args !== null
		&& typeof (args as IOpenCarouselSingleImageArgs).name === 'string'
		&& typeof (args as IOpenCarouselSingleImageArgs).mimeType === 'string'
		&& (args as IOpenCarouselSingleImageArgs).data instanceof Uint8Array;
}

// --- Actions ---

class OpenImageInCarouselAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.chat.openImageInCarousel',
			title: localize2('openImageInCarousel', "Open in Images Preview"),
			f1: false
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor, args?: unknown): Promise<void> {
		const editorService = accessor.get(IEditorService);

		let collection: IImageCarouselCollection;
		let startIndex: number;

		if (isCollectionArgs(args)) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
			collection = args.collection;
			startIndex = args.startIndex;
		} else if (isSingleImageArgs(args)) {
			collection = {
				id: generateUuid(),
				title: args.title ?? localize('imageCarousel.title', "Images Preview"),
				sections: [{
					title: '',
					images: [{
						id: generateUuid(),
						name: args.name,
						mimeType: args.mimeType,
						data: VSBuffer.wrap(args.data),
					}],
				}],
			};
			startIndex = 0;
		} else {
			return;
		}

		const input = new ImageCarouselEditorInput(collection, startIndex);
		await editorService.openEditor(input, { pinned: true });
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},resource=${resource})`);
		consoleObservableLogger.error(`Exception in run(accessor=${accessor},resource=${resource}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
	}
}

registerAction2(OpenImageInCarouselAction);

// --- Explorer Context Menu Integration ---

/** Supported media (image + video) extensions for the carousel explorer context menu. */
const MEDIA_EXTENSION_REGEX = /^\.(png|jpg|jpeg|jpe|gif|webp|svg|bmp|ico|mp4|webm|mov)$/i;

function isMediaResource(uri: URI): boolean {
	consoleObservableLogger.debug(`>>> Entering isMediaResource(uri=${uri})`);
	consoleObservableLogger.debug(`<<< Exiting isMediaResource(uri=${uri})`);
	return MEDIA_EXTENSION_REGEX.test(extname(uri));
}

async function collectImageFilesFromFolder(fileService: IFileService, folderUri: URI): Promise<URI[]> {
	const stat = await fileService.resolve(folderUri);
	consoleObservableLogger.debug(`collectImageFilesFromFolder(fileService=${fileService},folderUri=${folderUri}): stat → ${stat}`);
	const imageUris: URI[] = [];
	if (stat.children) {
		consoleObservableLogger.debug(`>>> Entering collectImageFilesFromFolder(fileService=${fileService},folderUri=${folderUri})`);
		for (const child of stat.children) {
			if (child.isFile && isMediaResource(child.resource)) {
				imageUris.push(child.resource);
			}
		consoleObservableLogger.debug(`<<< Exiting collectImageFilesFromFolder(fileService=${fileService},folderUri=${folderUri})`);
		}
	}
	imageUris.sort((a, b) => basename(a).localeCompare(basename(b)));
	return imageUris;
}

function createImageEntries(uris: URI[]): ICarouselImage[] {
	consoleObservableLogger.debug(`>>> Entering createImageEntries(uris=${uris})`);
	consoleObservableLogger.debug(`<<< Exiting createImageEntries(uris=${uris})`);
	return uris.map(uri => ({
		id: generateUuid(),
		name: basename(uri),
		mimeType: getMediaMime(uri.path) ?? 'image/png',
		uri,
	}));
}

class OpenImagesInCarouselFromExplorerAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.openImagesInCarousel',
			title: localize2('openImagesInCarousel', "Open in Images Preview"),
			f1: false,
			menu: [{
				id: MenuId.ExplorerContext,
				group: 'navigation',
				order: 25,
				when: ContextKeyExpr.and(
					ContextKeyExpr.has('config.imageCarousel.explorerContextMenu.enabled'),
					ContextKeyExpr.or(
						ExplorerFolderContext,
						ContextKeyExpr.regex(ResourceContextKey.Extension.key, MEDIA_EXTENSION_REGEX),
					),
				),
			}],
		});
	}

	async run(accessor: ServicesAccessor, resource?: URI): Promise<void> {
		const explorerService = accessor.get(IExplorerService);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): explorerService → ${explorerService}`);
		const fileService = accessor.get(IFileService);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): fileService → ${fileService}`);
		const editorService = accessor.get(IEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): editorService → ${editorService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): editorService → ${editorService}`);
		const notificationService = accessor.get(INotificationService);
		const contextService = accessor.get(IWorkspaceContextService);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): notificationService → ${notificationService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): contextService → ${contextService}`);

		const context = explorerService.getContext(true);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): context → ${context}`);

		let imageUris: URI[] = [];
		let startUri: URI | undefined;

		try {
			if (context.length === 0) {
				// Empty-space right-click: the explorer passes the workspace root
				// as the resource argument. Fall back to the first workspace folder
				// when no resource is available.
				let folderUri: URI | undefined;
				if (URI.isUri(resource)) {
					folderUri = resource;
				} else {
					const folders = contextService.getWorkspace().folders;
					consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): folders → ${folders}`);
					if (folders.length > 0) {
						folderUri = folders[0].uri;
					}
				}

				if (folderUri) {
					imageUris = await collectImageFilesFromFolder(fileService, folderUri);
				}
			} else {
				const hasSingleImageFile = context.length === 1 && !context[0].isDirectory && isMediaResource(context[0].resource);
				consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): hasSingleImageFile → ${hasSingleImageFile}`);

				if (hasSingleImageFile) {
					// Single image: show all sibling images in the same folder with
					// the selected image focused
					startUri = context[0].resource;
					const parentUri = dirname(context[0].resource);
					consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): parentUri → ${parentUri}`);
					imageUris = await collectImageFilesFromFolder(fileService, parentUri);
				} else {
					// Multiple items or a folder: collect images from selection,
					// deduplicating in case a folder and its children are both selected
					const seen = new ResourceSet();
					consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): seen → ${seen}`);
					for (const item of context) {
						if (item.isDirectory) {
							const folderImages = await collectImageFilesFromFolder(fileService, item.resource);
							consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): folderImages → ${folderImages}`);
							for (const uri of folderImages) {
								if (!seen.has(uri)) {
									seen.add(uri);
									imageUris.push(uri);
								}
							}
						} else if (isMediaResource(item.resource)) {
							if (!seen.has(item.resource)) {
								seen.add(item.resource);
								imageUris.push(item.resource);
								if (!startUri) {
									startUri = item.resource;
								}
							}
						}
					}
				}
			}
		} catch {
			consoleObservableLogger.error(`Exception in run(accessor=${accessor},resource=${resource}): (no error binding)`);
			notificationService.error(localize('folderReadError', "Could not read folder contents."));
			return;
		}

		if (imageUris.length === 0) {
			notificationService.info(localize('noImagesFound', "No images found in this folder."));
			return;
		}

		const images = createImageEntries(imageUris);
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): images → ${images}`);

		let startIndex = 0;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): startIndex → ${startIndex}`);
		if (startUri) {
			const idx = images.findIndex(img => img.uri?.toString() === startUri!.toString());
			consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): startIndex → ${startIndex}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): idx → ${idx}`);
			if (idx >= 0) {
				startIndex = idx;
			}
		}

		const collection: IImageCarouselCollection = {
			id: generateUuid(),
			title: localize('imageCarousel.explorerTitle', "Images Preview"),
			sections: [{
				title: '',
				images,
			}],
		};

		const input = new ImageCarouselEditorInput(collection, startIndex);
		await editorService.openEditor(input, { pinned: true });
		consoleObservableLogger.debug(`run(accessor=${accessor},resource=${resource}): input → ${input}`);
	}
}

registerAction2(OpenImagesInCarouselFromExplorerAction);
