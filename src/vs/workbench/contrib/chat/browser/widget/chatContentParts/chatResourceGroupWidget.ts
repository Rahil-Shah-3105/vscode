/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { disposableTimeout } from '../../../../../../base/common/async.js';
import { decodeBase64 } from '../../../../../../base/common/buffer.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../../base/common/event.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { basename, extname, joinPath } from '../../../../../../base/common/resources.js';
import { URI } from '../../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../../base/common/uuid.js';
import { localize, localize2 } from '../../../../../../nls.js';
import { MenuWorkbenchToolBar } from '../../../../../../platform/actions/browser/toolbar.js';
import { Action2, MenuId, registerAction2 } from '../../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { IContextMenuService } from '../../../../../../platform/contextview/browser/contextView.js';
import { IFileDialogService } from '../../../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../../../platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../../platform/label/common/label.js';
import { INotificationService } from '../../../../../../platform/notification/common/notification.js';
import { IProgressService, ProgressLocation } from '../../../../../../platform/progress/common/progress.js';
import { IWorkspaceContextService } from '../../../../../../platform/workspace/common/workspace.js';
import { REVEAL_IN_EXPLORER_COMMAND_ID } from '../../../../files/browser/fileConstants.js';
import { CHAT_ATTACHABLE_IMAGE_MIME_TYPES, getAttachableImageExtension } from '../../../common/model/chatModel.js';
import { IChatRequestVariableEntry } from '../../../common/attachments/chatVariableEntries.js';
import { ChatAttachmentsContentPart } from './chatAttachmentsContentPart.js';
import { IChatCollapsibleIODataPart } from './chatToolInputOutputContentPart.js';

export interface IChatToolOutputResourceToolbarContext {
	parts: IChatCollapsibleIODataPart[];
}

/**
 * Delay in milliseconds before decoding base64 image data.
 * This avoids expensive decode operations during scrolling.
 */
const IMAGE_DECODE_DELAY_MS = 100;

/**
 * A reusable widget for rendering a group of resource data parts (files, images)
 * with attachment pills and a toolbar with save actions.
 *
 * Used by ChatToolOutputContentSubPart and ChatMcpAppSubPart (for download resources).
 */
export class ChatResourceGroupWidget extends Disposable {
	public readonly domNode: HTMLElement;
	private readonly _onDidChangeHeight = this._register(new Emitter<void>());
	public readonly onDidChangeHeight = this._onDidChangeHeight.event;

	constructor(
		parts: IChatCollapsibleIODataPart[],
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IFileService private readonly _fileService: IFileService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(parts=${parts},_instantiationService=${_instantiationService},_contextMenuService=${_contextMenuService},_fileService=${_fileService})`);

		const el = dom.h('.chat-collapsible-io-resource-group', [
			dom.h('.chat-collapsible-io-resource-items@items'),
			dom.h('.chat-collapsible-io-resource-actions@actions'),
		]);

		this.domNode = el.root;
		this._fillInResourceGroup(parts, el.items, el.actions);
		consoleObservableLogger.debug(`constructor(parts=${parts},_instantiationService=${_instantiationService},_contextMenuService=${_contextMenuService},_fileService=${_fileService}): this.domNode → ${this.domNode}`);
	}

	private async _fillInResourceGroup(parts: IChatCollapsibleIODataPart[], itemsContainer: HTMLElement, actionsContainer: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering _fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer})`);
		// First pass: create entries immediately, using file placeholders for base64 images
		const entries: IChatRequestVariableEntry[] = [];
		const deferredImageParts: { index: number; part: IChatCollapsibleIODataPart; mimeType: string }[] = [];

		for (let i = 0; i < parts.length; i++) {
			const part = parts[i];
			const imageMimeType = getResourceImageMimeType(part);
			consoleObservableLogger.debug(`_fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): imageMimeType → ${imageMimeType}`);
			if (imageMimeType) {
				if (part.base64Value) {
					// Defer base64 decode - use file placeholder for now
					entries.push({ kind: 'file', id: generateUuid(), name: basename(part.uri), fullName: part.uri.path, value: part.uri });
					deferredImageParts.push({ index: i, part, mimeType: imageMimeType });
				} else if (part.value) {
					entries.push({ kind: 'image', id: generateUuid(), name: basename(part.uri), value: part.value, mimeType: imageMimeType, isURL: false, references: [{ kind: 'reference', reference: part.uri }] });
				} else {
					const value = await this._fileService.readFile(part.uri).then(f => f.value.buffer, () => undefined);
					if (!value) {
						entries.push({ kind: 'file', id: generateUuid(), name: basename(part.uri), fullName: part.uri.path, value: part.uri });
					} else {
						entries.push({ kind: 'image', id: generateUuid(), name: basename(part.uri), value, mimeType: imageMimeType, isURL: false, references: [{ kind: 'reference', reference: part.uri }] });
					}
				}
			} else {
				entries.push({ kind: 'file', id: generateUuid(), name: basename(part.uri), fullName: part.uri.path, value: part.uri });
			}
		}

		if (this._store.isDisposed) {
			return;
		}

		// Render attachments immediately with placeholders
		const attachments = this._register(this._instantiationService.createInstance(
			ChatAttachmentsContentPart,
			{
				variables: entries,
				limit: 5,
				contentReferences: undefined,
				domNode: undefined
			}
		));

		consoleObservableLogger.debug(`_fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): attachments → ${attachments}`);
		attachments.contextMenuHandler = (attachment, event) => {
			const index = entries.indexOf(attachment);
			const part = parts[index];
			if (part) {
				event.preventDefault();
				event.stopPropagation();

				this._contextMenuService.showContextMenu({
					menuId: MenuId.ChatToolOutputResourceContext,
					menuActionOptions: { shouldForwardArgs: true },
					getAnchor: () => ({ x: event.pageX, y: event.pageY }),
					getActionsContext: () => ({ parts: [part] } satisfies IChatToolOutputResourceToolbarContext),
				});
			}
		};

		itemsContainer.appendChild(attachments.domNode!);
		this._onDidChangeHeight.fire();

		const toolbar = this._register(this._instantiationService.createInstance(MenuWorkbenchToolBar, actionsContainer, MenuId.ChatToolOutputResourceToolbar, {
			menuOptions: {
				shouldForwardArgs: true,
			},
		}));
		toolbar.context = { parts } satisfies IChatToolOutputResourceToolbarContext;
		consoleObservableLogger.debug(`_fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): toolbar → ${toolbar}`);
		consoleObservableLogger.debug(`_fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): toolbar.context → ${toolbar.context}`);

		// Second pass: decode base64 images asynchronously and update in place
		if (deferredImageParts.length > 0) {
			this._register(disposableTimeout(() => {
				for (const { index, part, mimeType } of deferredImageParts) {
					try {
						const value = decodeBase64(part.base64Value!).buffer;
						consoleObservableLogger.debug(`_fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): value → ${value}`);
						entries[index] = { kind: 'image', id: generateUuid(), name: basename(part.uri), value, mimeType, isURL: false, references: [{ kind: 'reference', reference: part.uri }] };
					} catch {
						consoleObservableLogger.error(`Exception in _fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer}): (no error binding)`);
						// Keep the file placeholder on decode failure
					}
				}

				// Update attachments in place
				attachments.updateVariables(entries);
				this._onDidChangeHeight.fire();
			}, IMAGE_DECODE_DELAY_MS));
		}
		consoleObservableLogger.debug(`<<< Exiting _fillInResourceGroup(parts=${parts},itemsContainer=${itemsContainer},actionsContainer=${actionsContainer})`);
	}
}

function getResourceImageMimeType(part: IChatCollapsibleIODataPart): string | undefined {
	if (part.mimeType && getAttachableImageExtension(part.mimeType)) {
		consoleObservableLogger.debug(`>>> Entering getResourceImageMimeType(part=${part})`);
		return part.mimeType;
	}

	const extension = extname(part.uri).slice(1).toLowerCase();
	consoleObservableLogger.debug(`getResourceImageMimeType(part=${part}): extension → ${extension}`);
	return CHAT_ATTACHABLE_IMAGE_MIME_TYPES[extension];
}


class SaveResourcesAction extends Action2 {
	public static readonly ID = 'chat.toolOutput.save';
	constructor() {
		super({
			id: SaveResourcesAction.ID,
			title: localize2('chat.saveResources', "Save..."),
			icon: Codicon.cloudDownload,
			menu: [{
				id: MenuId.ChatToolOutputResourceToolbar,
				group: 'navigation',
				order: 1
			}, {
				id: MenuId.ChatToolOutputResourceContext,
			}]
		});
	}

	async run(accessor: ServicesAccessor, context: IChatToolOutputResourceToolbarContext) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context})`);
		const fileDialog = accessor.get(IFileDialogService);
		const fileService = accessor.get(IFileService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): fileDialog → ${fileDialog}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): fileService → ${fileService}`);
		const notificationService = accessor.get(INotificationService);
		const progressService = accessor.get(IProgressService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): notificationService → ${notificationService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): progressService → ${progressService}`);
		const workspaceContextService = accessor.get(IWorkspaceContextService);
		const commandService = accessor.get(ICommandService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): workspaceContextService → ${workspaceContextService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): commandService → ${commandService}`);
		const labelService = accessor.get(ILabelService);
		const defaultFilepath = await fileDialog.defaultFilePath();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): labelService → ${labelService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): defaultFilepath → ${defaultFilepath}`);

		const savePart = async (part: IChatCollapsibleIODataPart, isFolder: boolean, uri: URI) => {
			consoleObservableLogger.debug(`>>> Entering savePart(part=${part},isFolder=${isFolder},uri=${uri})`);
			const target = isFolder ? joinPath(uri, basename(part.uri)) : uri;
			try {
				consoleObservableLogger.debug(`savePart(part=${part},isFolder=${isFolder},uri=${uri}): target → ${target}`);
				if (part.kind === 'data') {
					await fileService.copy(part.uri, target, true);
				} else {
					// MCP doesn't support streaming data, so no sense trying
					const contents = await fileService.readFile(part.uri);
					consoleObservableLogger.debug(`savePart(part=${part},isFolder=${isFolder},uri=${uri}): contents → ${contents}`);
					await fileService.writeFile(target, contents.value);
				}
			} catch (e) {
				consoleObservableLogger.error(`Exception in run(accessor=${accessor},context=${context}): ${(e as Error).message}`, e);
				notificationService.error(localize('chat.saveResources.error', "Failed to save {0}: {1}", basename(part.uri), e));
				consoleObservableLogger.debug(`<<< Exiting savePart(part=${part},isFolder=${isFolder},uri=${uri})`);
			}
			consoleObservableLogger.error(`Exception in savePart(part=${part},isFolder=${isFolder},uri=${uri}): ${(e as Error).message}`, e);
		};

		const withProgress = async (thenReveal: URI, todo: (() => Promise<void>)[]) => {
			consoleObservableLogger.debug(`>>> Entering withProgress(thenReveal=${thenReveal},todo=${todo})`);
			await progressService.withProgress({
				location: ProgressLocation.Notification,
				delay: 5_000,
				title: localize('chat.saveResources.progress', "Saving resources..."),
			}, async report => {
				for (const task of todo) {
					await task();
					report.report({ increment: 1, total: todo.length });
				}
			});

			if (workspaceContextService.isInsideWorkspace(thenReveal)) {
				commandService.executeCommand(REVEAL_IN_EXPLORER_COMMAND_ID, thenReveal);
			} else {
				notificationService.info(localize('chat.saveResources.reveal', "Saved resources to {0}", labelService.getUriLabel(thenReveal)));
				consoleObservableLogger.debug(`<<< Exiting withProgress(thenReveal=${thenReveal},todo=${todo})`);
			}
		};

		if (context.parts.length === 1) {
			const part = context.parts[0];
			const uri = await fileDialog.pickFileToSave(joinPath(defaultFilepath, basename(part.uri)));
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): uri → ${uri}`);
			if (!uri) {
				return;
			}
			await withProgress(uri, [() => savePart(part, false, uri)]);
		} else {
			const uris = await fileDialog.showOpenDialog({
				title: localize('chat.saveResources.title', "Pick folder to save resources"),
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				defaultUri: workspaceContextService.getWorkspace().folders[0]?.uri,
			});

			if (!uris?.length) {
				return;
			}

			await withProgress(uris[0], context.parts.map(part => () => savePart(part, true, uris[0])));
		}
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},context=${context})`);
	}
}

registerAction2(SaveResourcesAction);
