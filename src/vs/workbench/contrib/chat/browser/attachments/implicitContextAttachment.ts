/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { StandardKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
import { StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { KeyCode } from '../../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { basename, dirname } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { isLocation, Location } from '../../../../../editor/common/languages.js';
import { getIconClasses } from '../../../../../editor/common/services/getIconClasses.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { localize } from '../../../../../nls.js';
import { getFlatContextMenuActions } from '../../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { IMenuService, MenuId } from '../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { FileKind, IFileService } from '../../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { IResourceLabel, ResourceLabels } from '../../../../browser/labels.js';
import { ResourceContextKey } from '../../../../common/contextkeys.js';
import { ChatContextIconPath, IChatRequestStringVariableEntry, isStringImplicitContextValue, resolveChatContextIcon } from '../../common/attachments/chatVariableEntries.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { isDark } from '../../../../../platform/theme/common/theme.js';
import { IChatWidget } from '../chat.js';
import { ChatAttachmentModel } from './chatAttachmentModel.js';
import { IChatContextService } from '../contextContrib/chatContextService.js';
import { ChatImplicitContext, ChatImplicitContexts } from './chatImplicitContext.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { IBrowserViewWorkbenchService } from '../../../browserView/common/browserView.js';
import { BrowserViewUri } from '../../../../../platform/browserView/common/browserViewUri.js';

export class ImplicitContextAttachmentWidget extends Disposable {

	private readonly renderDisposables = this._register(new DisposableStore());
	private renderedCount = 0;

	constructor(
		private readonly widgetRef: () => IChatWidget | undefined,
		private readonly isAttachmentAlreadyAttached: (targetUri: URI | undefined, targetRange: IRange | undefined, targetHandle: number | undefined) => boolean,
		private readonly attachment: ChatImplicitContexts,
		private readonly resourceLabels: ResourceLabels,
		private readonly attachmentModel: ChatAttachmentModel,
		private readonly domNode: HTMLElement,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@ILabelService private readonly labelService: ILabelService,
		@IMenuService private readonly menuService: IMenuService,
		@IFileService private readonly fileService: IFileService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IModelService private readonly modelService: IModelService,
		@IHoverService private readonly hoverService: IHoverService,
		@IConfigurationService private readonly configService: IConfigurationService,
		@IChatContextService private readonly chatContextService: IChatContextService,
		@IBrowserViewWorkbenchService private readonly browserViewService: IBrowserViewWorkbenchService,
		@IThemeService private readonly themeService: IThemeService,
	) {
		super();

		this.render();

		// A light/dark icon must be reapplied when the color theme changes so the correct uri is used
		this._register(this.themeService.onDidColorThemeChange(() => {
			if (this._hasDualPathIcon()) {
				this.render();
			}
		}));
	}

	private _hasDualPathIcon(): boolean {
		consoleObservableLogger.debug('>>> Entering _hasDualPathIcon()');
		return this.attachment.values.some(context => {
			const iconPath = context.iconPath;
		consoleObservableLogger.debug('<<< Exiting _hasDualPathIcon()');
			return !!iconPath && !ThemeIcon.isThemeIcon(iconPath) && !URI.isUri(iconPath);
		});
	}

	private render() {
		consoleObservableLogger.debug('>>> Entering render()');
		this.renderDisposables.clear();
		this.renderedCount = 0;

		consoleObservableLogger.debug(`render(): this.renderedCount → ${this.renderedCount}`);
		for (const context of this.attachment.values) {
			const targetUri: URI | undefined = context.uri;
			const targetRange = isLocation(context.value) ? context.value.range : undefined;
			consoleObservableLogger.debug(`render(): targetRange → ${targetRange}`);
			const targetHandle = isStringImplicitContextValue(context.value) ? context.value.handle : undefined;
			consoleObservableLogger.debug(`render(): targetHandle → ${targetHandle}`);
			const currentlyAttached = this.isAttachmentAlreadyAttached(targetUri, targetRange, targetHandle);
			consoleObservableLogger.debug(`render(): currentlyAttached → ${currentlyAttached}`);
			if (!currentlyAttached) {
				this.renderMainContext(context, context.isSelection);
				this.renderedCount++;
				consoleObservableLogger.debug('<<< Exiting render()');
			}
		}
	}

	get hasRenderedContexts(): boolean {
		return this.renderedCount > 0;
	}

	private renderMainContext(context: ChatImplicitContext, isSelection?: boolean) {
		consoleObservableLogger.debug(`>>> Entering renderMainContext(context=${context},isSelection=${isSelection})`);
		const contextNode = dom.$('.chat-attached-context-attachment.show-file-icons.implicit');
		this.domNode.appendChild(contextNode);
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): contextNode → ${contextNode}`);
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): contextNode.tabIndex → ${contextNode.tabIndex}`);
		contextNode.tabIndex = 0;

		contextNode.classList.toggle('disabled', !context.enabled);
		const file: URI | undefined = context.uri;
		const attachmentTypeName = file?.scheme === Schemas.vscodeNotebookCell ? localize('cell.lowercase', "cell") : localize('file.lowercase', "file");
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): attachmentTypeName → ${attachmentTypeName}`);
		const contextLabel = context.name ?? (file ? basename(file) : localize('implicitContextFallback', "context"));
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): contextLabel → ${contextLabel}`);

		const isSuggestedEnabled = this.configService.getValue('chat.implicitContext.suggestedContext');
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): isSuggestedEnabled → ${isSuggestedEnabled}`);

		// Create toggle button BEFORE the label so it appears on the left
		if (isSuggestedEnabled) {
			if (!isSelection) {
				const buttonMsg = context.enabled
					? localize('disableImplicitContext', "Disable {0} context {1}", attachmentTypeName, contextLabel)
					: localize('addToContext', "Add {0} to context", contextLabel);
				const toggleButton = this.renderDisposables.add(new Button(contextNode, { supportIcons: true, title: buttonMsg }));
				toggleButton.icon = context.enabled ? Codicon.closeCompact : Codicon.addCompact;
				this.renderDisposables.add(toggleButton.onDidClick(async (e) => {
					consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): toggleButton.icon → ${toggleButton.icon}`);
					e.stopPropagation();
					e.preventDefault();
					if (!context.enabled) {
						await this.convertToRegularAttachment(context);
					}
					context.enabled = false;
					consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): context.enabled → ${context.enabled}`);
				}));
			} else {
				const pinButtonMsg = localize('pinSelection', "Pin selection");
				const pinButton = this.renderDisposables.add(new Button(contextNode, { supportIcons: true, title: pinButtonMsg }));
				pinButton.icon = Codicon.pinned;
				this.renderDisposables.add(pinButton.onDidClick(async (e) => {
					consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): pinButton.icon → ${pinButton.icon}`);
					e.stopPropagation();
					e.preventDefault();
					await this.pinSelection();
				}));
			}

			if (!context.enabled && isSelection) {
				contextNode.classList.remove('disabled');
			}

			this.renderDisposables.add(dom.addDisposableListener(contextNode, dom.EventType.CLICK, async (e) => {
				if (!context.enabled && !isSelection) {
					await this.convertToRegularAttachment(context);
				}
			}));

			this.renderDisposables.add(dom.addDisposableListener(contextNode, dom.EventType.KEY_DOWN, async (e) => {
				const event = new StandardKeyboardEvent(e);
				if (event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
					if (!context.enabled && !isSelection) {
						e.preventDefault();
						e.stopPropagation();
						await this.convertToRegularAttachment(context);
					}
				}
			}));
		} else {
			const buttonMsg = context.enabled ? localize('disable', "Disable current {0} context", attachmentTypeName) : localize('enable', "Enable current {0} context", attachmentTypeName);
			consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): buttonMsg → ${buttonMsg}`);
			const toggleButton = this.renderDisposables.add(new Button(contextNode, { supportIcons: true, title: buttonMsg }));
			consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): toggleButton → ${toggleButton}`);
			toggleButton.icon = context.enabled ? Codicon.eye : Codicon.eyeClosed;
			this.renderDisposables.add(toggleButton.onDidClick((e) => {
				e.stopPropagation(); // prevent it from triggering the click handler on the parent immediately after rerendering
				context.enabled = !context.enabled;
			}));
		}

		const label = this.renderDisposables.add(this.resourceLabels.create(contextNode, { supportIcons: true }));
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): label → ${label}`);

		let title: string | undefined;
		let markdownTooltip: IMarkdownString | undefined;
		if (isStringImplicitContextValue(context.value)) {
			markdownTooltip = context.value.tooltip;
			title = this.renderString(label, context.name, context.iconPath, context.value.resourceUri, markdownTooltip, localize('openFile', "Current file context"));
			contextNode.ariaLabel = localize('chat.implicitStringContext', "Suggested context, {0}", context.name);
		} else {
			title = this.renderResource(context.value, context.isSelection, context.enabled, label, contextNode);
		}

		if (markdownTooltip || title) {
			this.renderDisposables.add(this.hoverService.setupDelayedHover(contextNode, {
				content: markdownTooltip! ?? title!,
				appearance: { showPointer: true },
			}));
		}

		// Context menu
		const scopedContextKeyService = this.renderDisposables.add(this.contextKeyService.createScoped(contextNode));
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): scopedContextKeyService → ${scopedContextKeyService}`);

		const resourceContextKey = this.renderDisposables.add(new ResourceContextKey(scopedContextKeyService, this.fileService, this.languageService, this.modelService));
		consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): resourceContextKey → ${resourceContextKey}`);
		resourceContextKey.set(file);

		this.renderDisposables.add(dom.addDisposableListener(contextNode, dom.EventType.CONTEXT_MENU, async domEvent => {
			const event = new StandardMouseEvent(dom.getWindow(domEvent), domEvent);
			consoleObservableLogger.debug(`renderMainContext(context=${context},isSelection=${isSelection}): event → ${event}`);
			dom.EventHelper.stop(domEvent, true);

			this.contextMenuService.showContextMenu({
				contextKeyService: scopedContextKeyService,
				getAnchor: () => event,
				getActions: () => {
					const menu = this.menuService.getMenuActions(MenuId.ChatInputResourceAttachmentContext, scopedContextKeyService, { arg: file });
					consoleObservableLogger.debug(`<<< Exiting renderMainContext(context=${context},isSelection=${isSelection})`);
					return getFlatContextMenuActions(menu);
				},
			});
		}));
	}

	private renderString(resourceLabel: IResourceLabel, name: string, iconPath: ChatContextIconPath | undefined, resourceUri: URI | undefined, markdownTooltip: IMarkdownString | undefined, defaultTitle: string): string | undefined {
		// Don't set title if we have a markdown tooltip - the hover service will handle it
		const title = markdownTooltip ? undefined : defaultTitle;

		// Derive icon classes from resourceUri for file/folder theme icons
		if (iconPath && ThemeIcon.isThemeIcon(iconPath) && (ThemeIcon.isFile(iconPath) || ThemeIcon.isFolder(iconPath)) && resourceUri) {
			consoleObservableLogger.debug(`>>> Entering renderString(resourceLabel=${resourceLabel},name=${name},iconPath=${iconPath},resourceUri=${resourceUri},markdownTooltip=${markdownTooltip},defaultTitle=${defaultTitle})`);
			const fileKind = ThemeIcon.isFolder(iconPath) ? FileKind.FOLDER : FileKind.FILE;
			const iconClasses = getIconClasses(this.modelService, this.languageService, resourceUri, fileKind);
			consoleObservableLogger.debug(`renderString(resourceLabel=${resourceLabel},name=${name},iconPath=${iconPath},resourceUri=${resourceUri},markdownTooltip=${markdownTooltip},defaultTitle=${defaultTitle}): fileKind → ${fileKind}`);
			consoleObservableLogger.debug(`renderString(resourceLabel=${resourceLabel},name=${name},iconPath=${iconPath},resourceUri=${resourceUri},markdownTooltip=${markdownTooltip},defaultTitle=${defaultTitle}): iconClasses → ${iconClasses}`);
			resourceLabel.setLabel(name, undefined, { extraClasses: iconClasses, title });
		} else {
			const resolvedIcon = iconPath ? resolveChatContextIcon(iconPath, isDark(this.themeService.getColorTheme().type)) : undefined;
			resourceLabel.setLabel(name, undefined, { iconPath: resolvedIcon, title });
			consoleObservableLogger.debug(`renderString(resourceLabel=${resourceLabel},name=${name},iconPath=${iconPath},resourceUri=${resourceUri},markdownTooltip=${markdownTooltip},defaultTitle=${defaultTitle}): resolvedIcon → ${resolvedIcon}`);
		}
		return title;
	}

	private renderResource(attachmentValue: Location | URI | undefined, isSelection: boolean, enabled: boolean, label: IResourceLabel, contextNode: HTMLElement): string | undefined {
		const file = URI.isUri(attachmentValue) ? attachmentValue : attachmentValue!.uri;
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): file → ${file}`);
		const range = URI.isUri(attachmentValue) || !isSelection ? undefined : attachmentValue!.range;
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): range → ${range}`);

		if (file.scheme === Schemas.vscodeBrowser) {
			consoleObservableLogger.debug(`>>> Entering renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode})`);
			consoleObservableLogger.debug(`<<< Exiting renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode})`);
			return this.renderBrowserResource(file, label, contextNode);
		}

		const attachmentTypeName = file.scheme === Schemas.vscodeNotebookCell ? localize('cell.lowercase', "cell") : localize('file.lowercase', "file");
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): attachmentTypeName → ${attachmentTypeName}`);

		const fileBasename = basename(file);
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): fileBasename → ${fileBasename}`);
		const fileDirname = dirname(file);
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): fileDirname → ${fileDirname}`);
		const friendlyName = `${fileBasename} ${fileDirname}`;
		const ariaLabel = range
			? localize('chat.implicitFileContextWithRange', "Suggested context, {0}, {1}, line {2} to line {3}", attachmentTypeName, friendlyName, range.startLineNumber, range.endLineNumber)
			: localize('chat.implicitFileContext', "Suggested context, {0}, {1}", attachmentTypeName, friendlyName);

		const uriLabel = this.labelService.getUriLabel(file, { relative: true });
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): uriLabel → ${uriLabel}`);
		const currentFile = localize('openEditor', "Current {0} context", attachmentTypeName);
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): currentFile → ${currentFile}`);
		const inactive = localize('enableHint', "Enable current {0} context", attachmentTypeName);
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): inactive → ${inactive}`);
		const currentFileHint = enabled || isSelection ? currentFile : inactive;
		const title = `${currentFileHint}\n${uriLabel}`;

		label.setFile(file, {
			fileKind: FileKind.FILE,
			hidePath: true,
			range,
			title
		});
		contextNode.ariaLabel = ariaLabel;
		consoleObservableLogger.debug(`renderResource(attachmentValue=${attachmentValue},isSelection=${isSelection},enabled=${enabled},label=${label},contextNode=${contextNode}): contextNode.ariaLabel → ${contextNode.ariaLabel}`);

		return title;
	}

	private renderBrowserResource(browserUri: URI, label: IResourceLabel, contextNode: HTMLElement): string | undefined {
		const id = BrowserViewUri.getId(browserUri);
		consoleObservableLogger.debug(`renderBrowserResource(browserUri=${browserUri},label=${label},contextNode=${contextNode}): id → ${id}`);
		const input = id && this.browserViewService.getKnownBrowserViews().get(id);
		consoleObservableLogger.debug(`renderBrowserResource(browserUri=${browserUri},label=${label},contextNode=${contextNode}): input → ${input}`);
		if (!input) {
			consoleObservableLogger.debug(`>>> Entering renderBrowserResource(browserUri=${browserUri},label=${label},contextNode=${contextNode})`);
			consoleObservableLogger.debug(`<<< Exiting renderBrowserResource(browserUri=${browserUri},label=${label},contextNode=${contextNode})`);
			return undefined;
		}

		const update = () => {
			consoleObservableLogger.debug('>>> Entering update()');
			label.setLabel(input.getName(), undefined, { iconPath: Codicon.globe });
			contextNode.ariaLabel = localize('chat.implicitBrowserContext', "Suggested browser context, {0}", input.getName());
			consoleObservableLogger.debug('<<< Exiting update()');
		};
		update();

		// Keep label in sync as the user navigates
		this.renderDisposables.add(input.onDidChangeLabel(() => update()));

		return input.getTitle();
	}

	private async convertToRegularAttachment(attachment: ChatImplicitContext): Promise<void> {
		if (!attachment.value) {
			consoleObservableLogger.debug(`>>> Entering convertToRegularAttachment(attachment=${attachment})`);
			return;
		}
		if (isStringImplicitContextValue(attachment.value)) {
			if (attachment.value.value === undefined) {
				await this.chatContextService.resolveChatContext(attachment.value);
			}
			const context: IChatRequestStringVariableEntry = {
				kind: 'string',
				value: attachment.value.value,
				id: attachment.id,
				name: attachment.name,
				iconPath: attachment.value.iconPath,
				modelDescription: attachment.modelDescription,
				uri: attachment.value.uri,
				resourceUri: attachment.value.resourceUri,
				tooltip: attachment.value.tooltip,
				commandId: attachment.value.commandId,
				handle: attachment.value.handle
			};
			this.attachmentModel.addContext(context);
		} else {
			const file = URI.isUri(attachment.value) ? attachment.value : attachment.value.uri;
			if (file.scheme === Schemas.vscodeNotebookCell && isLocation(attachment.value)) {
				this.attachmentModel.addFile(file, attachment.value.range);
			} else {
				this.attachmentModel.addFile(file);
			}
		}
		this.widgetRef()?.focusInput();
	}

	private async pinSelection(): Promise<void> {
		for (const attachment of this.attachment.values) {
			consoleObservableLogger.debug('>>> Entering pinSelection()');
			if (!attachment.value || !attachment.isSelection) {
				continue;
			}

			if (!URI.isUri(attachment.value) && !isStringImplicitContextValue(attachment.value)) {
				const location = attachment.value;
				this.attachmentModel.addFile(location.uri, location.range);
			consoleObservableLogger.debug('<<< Exiting pinSelection()');
			}
		}
		this.widgetRef()?.focusInput();
	}
}
