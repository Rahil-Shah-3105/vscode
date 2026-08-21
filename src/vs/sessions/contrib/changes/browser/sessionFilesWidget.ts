/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/sessionFilesWidget.css';
import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { IListRenderer, IListVirtualDelegate } from '../../../../base/browser/ui/list/list.js';
import { Gesture, EventType as TouchEventType } from '../../../../base/browser/touch.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { toAction } from '../../../../base/common/actions.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { autorun, IObservable } from '../../../../base/common/observable.js';
import { basename } from '../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { WorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { FileKind, IFileService } from '../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { WorkbenchList } from '../../../../platform/list/browser/listService.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { DEFAULT_LABELS_CONTAINER, IResourceLabel, ResourceLabels } from '../../../../workbench/browser/labels.js';
import { createFileIconThemableTreeContainerScope } from '../../../../workbench/contrib/files/browser/views/explorerView.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../workbench/services/editor/common/editorService.js';
import { ISessionFile, SessionFileOperation } from '../../../services/sessions/common/session.js';

const $ = dom.$;

/** Minimal input contract for {@link SessionFilesWidget.setInput}. */
export interface ISessionFilesInput {
	readonly sessionFilesObs: IObservable<readonly ISessionFile[]>;
}

class SessionFileListDelegate implements IListVirtualDelegate<ISessionFile> {
	static readonly ITEM_HEIGHT = 22;

	getHeight(_element: ISessionFile): number {
		consoleObservableLogger.debug(`>>> Entering getHeight(_element=${_element})`);
		consoleObservableLogger.debug(`<<< Exiting getHeight(_element=${_element})`);
		return SessionFileListDelegate.ITEM_HEIGHT;
	}

	getTemplateId(_element: ISessionFile): string {
		consoleObservableLogger.debug(`>>> Entering getTemplateId(_element=${_element})`);
		consoleObservableLogger.debug(`<<< Exiting getTemplateId(_element=${_element})`);
		return SessionFileListRenderer.TEMPLATE_ID;
	}
}

interface ISessionFileTemplateData {
	readonly label: IResourceLabel;
	readonly toolbar: WorkbenchToolBar;
	readonly templateDisposables: DisposableStore;
}

class SessionFileListRenderer implements IListRenderer<ISessionFile, ISessionFileTemplateData> {
	static readonly TEMPLATE_ID = 'sessionFile';
	readonly templateId = SessionFileListRenderer.TEMPLATE_ID;

	constructor(
		private readonly _labels: ResourceLabels,
		private readonly _onOpenFile: (file: ISessionFile) => void,
		@ILabelService private readonly _labelService: ILabelService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
	) { }

	renderTemplate(container: HTMLElement): ISessionFileTemplateData {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const templateDisposables = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateDisposables → ${templateDisposables}`);
		const row = dom.append(container, $('.session-files-widget-file'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): row → ${row}`);
		const label = templateDisposables.add(this._labels.create(row));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): label → ${label}`);

		const actionBarContainer = $('.chat-collapsible-list-action-bar');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): actionBarContainer → ${actionBarContainer}`);
		const toolbar = templateDisposables.add(this._instantiationService.createInstance(WorkbenchToolBar, actionBarContainer, undefined));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): toolbar → ${toolbar}`);
		label.element.appendChild(actionBarContainer);

		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { label, toolbar, templateDisposables };
	}

	renderElement(element: ISessionFile, _index: number, templateData: ISessionFileTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},_index=${_index},templateData=${templateData})`);
		templateData.label.setResource({
			resource: element.uri,
			name: basename(element.uri),
		}, {
			fileKind: FileKind.FILE,
			fileDecorations: undefined,
			strikethrough: element.operation === SessionFileOperation.Deleted,
			title: getSessionFileTitle(element, this._labelService),
		});

		templateData.toolbar.setActions([toAction({
			id: 'sessionFiles.openFile',
			label: localize('sessionFiles.openFileAction', "Open File"),
			class: ThemeIcon.asClassName(Codicon.goToFile),
			run: () => this._onOpenFile(element),
		})]);
		consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},_index=${_index},templateData=${templateData})`);
	}

	disposeTemplate(templateData: ISessionFileTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.templateDisposables.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}

/**
 * A widget that lists the files created, edited or deleted **outside** the
 * session workspace during the session. Rendered between the changes tree and
 * the CI checks widget in the changes view as a resizable SplitView pane.
 *
 * The collapse/resize behaviour mirrors {@link CIStatusWidget}.
 */
export class SessionFilesWidget extends Disposable {

	static readonly HEADER_HEIGHT = 34; // 6px header margin-top + 8px header padding + 20px header min-height
	static readonly MIN_BODY_HEIGHT = 3 * SessionFileListDelegate.ITEM_HEIGHT;
	static readonly PREFERRED_BODY_HEIGHT = 3 * SessionFileListDelegate.ITEM_HEIGHT;
	static readonly MAX_BODY_HEIGHT = 240;

	private readonly _domNode: HTMLElement;
	private readonly _headerNode: HTMLElement;
	private readonly _titleNode: HTMLElement;
	private readonly _titleLabelNode: HTMLElement;
	private readonly _countNode: HTMLElement;
	private readonly _chevronNode: HTMLElement;
	private readonly _bodyNode: HTMLElement;
	private readonly _list: WorkbenchList<ISessionFile>;
	private readonly _labels: ResourceLabels;

	private readonly _onDidChangeHeight = this._register(new Emitter<void>());
	readonly onDidChangeHeight = this._onDidChangeHeight.event;

	private readonly _onDidToggleCollapsed = this._register(new Emitter<boolean>());
	readonly onDidToggleCollapsed = this._onDidToggleCollapsed.event;

	private _fileCount = 0;
	private _collapsed = false;

	get element(): HTMLElement {
		return this._domNode;
	}

	/** The full content height the widget would like (header + all files). */
	get desiredHeight(): number {
		if (this._fileCount === 0) {
			return 0;
		}
		if (this._collapsed) {
			return SessionFilesWidget.HEADER_HEIGHT;
		}
		return SessionFilesWidget.HEADER_HEIGHT + this._fileCount * SessionFileListDelegate.ITEM_HEIGHT;
	}

	/** Whether the widget is currently visible (has files to show). */
	get visible(): boolean {
		return this._fileCount > 0;
	}

	/** Whether the body is collapsed (header-only). */
	get collapsed(): boolean {
		return this._collapsed;
	}

	constructor(
		container: HTMLElement,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ILabelService private readonly _labelService: ILabelService,
		@IEditorService private readonly _editorService: IEditorService,
		@IHoverService private readonly _hoverService: IHoverService,
		@IFileService private readonly _fileService: IFileService,
		@IThemeService private readonly _themeService: IThemeService,
	) {
		super();
		this._labels = this._register(this._instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));

		this._domNode = dom.append(container, $('.session-files-widget'));
		this._domNode.style.display = 'none';

		// Enable file icons from the active file icon theme for the resource
		// labels rendered in this widget's list.
		this._register(createFileIconThemableTreeContainerScope(this._domNode, this._themeService));

		// Header (always visible, click to collapse/expand)
		this._headerNode = dom.append(this._domNode, $('.session-files-widget-header'));
		this._titleNode = dom.append(this._headerNode, $('.session-files-widget-title'));
		this._titleLabelNode = dom.append(this._titleNode, $('.session-files-widget-title-label'));
		this._titleLabelNode.textContent = localize('sessionFiles.label', "Other Files");
		// File count shown in the header only while collapsed (mirrors the
		// customizations section in the sessions view).
		this._countNode = dom.append(this._headerNode, $('.session-files-widget-count.hidden'));
		this._chevronNode = dom.append(this._headerNode, $('.group-chevron'));
		this._chevronNode.classList.add(...ThemeIcon.asClassNameArray(Codicon.chevronDown));

		this._headerNode.setAttribute('role', 'button');
		this._headerNode.setAttribute('aria-label', localize('sessionFiles.toggle', "Toggle Other Files"));
		this._headerNode.setAttribute('aria-expanded', 'true');
		this._headerNode.tabIndex = 0;

		this._register(this._hoverService.setupManagedHover(
			getDefaultHoverDelegate('mouse'),
			this._headerNode,
			localize('sessionFiles.hover', "Files created, edited, or deleted outside the workspace during this session. These files are not part of the workspace and won't be committed."),
		));

		// Register the gesture target so the toggle works on touch platforms
		// (notably iOS) in the Sessions window, then handle both mouse click and
		// touch tap.
		this._register(Gesture.addTarget(this._headerNode));
		for (const eventType of [dom.EventType.CLICK, TouchEventType.Tap]) {
			this._register(dom.addDisposableListener(this._headerNode, eventType, () => {
				this._toggleCollapsed();
			}));
		}
		this._register(dom.addDisposableListener(this._headerNode, dom.EventType.KEY_DOWN, e => {
			if ((e.key === 'Enter' || e.key === ' ') && e.target === this._headerNode) {
				e.preventDefault();
				this._toggleCollapsed();
			}
		}));

		// Body (list of files)
		const bodyId = 'session-files-widget-body';
		consoleObservableLogger.debug(`constructor(container=${container},_instantiationService=${_instantiationService},_labelService=${_labelService},_editorService=${_editorService},_hoverService=${_hoverService},_fileService=${_fileService},_themeService=${_themeService}): bodyId → ${bodyId}`);
		this._bodyNode = dom.append(this._domNode, $(`.${bodyId}`));
		this._bodyNode.id = bodyId;
		this._headerNode.setAttribute('aria-controls', bodyId);

		const listContainer = $('.session-files-widget-list');
		this._list = this._register(this._instantiationService.createInstance(
			WorkbenchList<ISessionFile>,
			'SessionFilesWidget',
			listContainer,
			new SessionFileListDelegate(),
			[this._instantiationService.createInstance(SessionFileListRenderer, this._labels, (file: ISessionFile) => this._openFilePlain(file))],
			{
				multipleSelectionSupport: false,
				openOnSingleClick: true,
				accessibilityProvider: {
					getWidgetAriaLabel: () => localize('sessionFiles.listAriaLabel', "Other Files"),
					getAriaLabel: item => localize('sessionFiles.fileAriaLabel', "{0}, {1}", basename(item.uri), getSessionFileOperationLabel(item.operation)),
				},
				keyboardNavigationLabelProvider: {
					getKeyboardNavigationLabel: item => basename(item.uri),
				},
			},
		));
		this._bodyNode.appendChild(listContainer);
		consoleObservableLogger.debug(`constructor(container=${container},_instantiationService=${_instantiationService},_labelService=${_labelService},_editorService=${_editorService},_hoverService=${_hoverService},_fileService=${_fileService},_themeService=${_themeService}): listContainer → ${listContainer}`);

		this._register(this._list.onDidOpen(e => {
			if (e.element) {
				void this._openFile(e.element, !!e.editorOptions?.preserveFocus, !!e.editorOptions?.pinned);
			}
		}));
	}

	setInput(input: ISessionFilesInput): IDisposable {
		return autorun(reader => {
			const files = input.sessionFilesObs.read(reader);

			const oldCount = this._fileCount;
			this._fileCount = files.length;

			if (files.length === 0) {
				this._renderBody([]);
				this._domNode.style.display = 'none';
				if (oldCount !== 0) {
					this._onDidChangeHeight.fire();
				}
				return;
			}

			this._domNode.style.display = '';
			this._renderBody(files);
			this._renderCount();

			if (this._fileCount !== oldCount) {
				this._onDidChangeHeight.fire();
			}
		});
	}

	/**
	 * Layout the widget body list to the given height.
	 * Called by the parent view after computing available space.
	 */
	layout(height: number): void {
		if (this._collapsed) {
			consoleObservableLogger.debug(`>>> Entering layout(height=${height})`);
			this._bodyNode.style.display = 'none';
			consoleObservableLogger.debug(`<<< Exiting layout(height=${height})`);
			return;
		}
		this._bodyNode.style.display = '';
		this._list.layout(height);
	}

	private _toggleCollapsed(): void {
		consoleObservableLogger.debug('>>> Entering _toggleCollapsed()');
		this.setCollapsed(!this._collapsed);
		consoleObservableLogger.debug('<<< Exiting _toggleCollapsed()');
	}

	/** Sets the collapsed state and notifies the SplitView layout. */
	setCollapsed(collapsed: boolean): void {
		if (this._collapsed === collapsed) {
			consoleObservableLogger.debug(`>>> Entering setCollapsed(collapsed=${collapsed})`);
			consoleObservableLogger.debug(`<<< Exiting setCollapsed(collapsed=${collapsed})`);
			return;
		}
		this._setCollapsed(collapsed);
		this._onDidToggleCollapsed.fire(collapsed);
		this._onDidChangeHeight.fire();
	}

	/**
	 * Expand the body if it is currently collapsed, notifying listeners so the
	 * parent pane restores its size. No-op when already expanded.
	 */
	expand(): void {
		consoleObservableLogger.debug('>>> Entering expand()');
		this.setCollapsed(false);
		consoleObservableLogger.debug('<<< Exiting expand()');
	}

	/**
	 * Move keyboard focus into the files list. Falls back to the header when the
	 * body is collapsed or there is nothing to focus.
	 */
	focus(): void {
		if (this._collapsed || this._fileCount === 0) {
			consoleObservableLogger.debug('>>> Entering focus()');
			this._headerNode.focus();
			consoleObservableLogger.debug('<<< Exiting focus()');
			return;
		}
		this._list.domFocus();
		if (this._list.length > 0 && this._list.getFocus().length === 0) {
			this._list.setFocus([0]);
		}
	}

	private _setCollapsed(collapsed: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _setCollapsed(collapsed=${collapsed})`);
		this._collapsed = collapsed;
		this._updateChevron();
		this._headerNode.classList.toggle('collapsed', collapsed);
		consoleObservableLogger.debug(`_setCollapsed(collapsed=${collapsed}): this._collapsed → ${this._collapsed}`);
		this._headerNode.setAttribute('aria-expanded', String(!collapsed));
		this._renderCount();
		consoleObservableLogger.debug(`<<< Exiting _setCollapsed(collapsed=${collapsed})`);
	}

	/** Show the file count in the header only while collapsed. */
	private _renderCount(): void {
		consoleObservableLogger.debug('>>> Entering _renderCount()');
		this._countNode.textContent = this._fileCount > 0 ? `${this._fileCount}` : '';
		this._countNode.classList.toggle('hidden', !this._collapsed || this._fileCount === 0);
		consoleObservableLogger.debug('<<< Exiting _renderCount()');
	}

	private _updateChevron(): void {
		consoleObservableLogger.debug('>>> Entering _updateChevron()');
		this._chevronNode.className = 'group-chevron';
		this._chevronNode.classList.add(
			...ThemeIcon.asClassNameArray(
				this._collapsed ? Codicon.chevronRight : Codicon.chevronDown
			)
		);
		consoleObservableLogger.debug('<<< Exiting _updateChevron()');
	}

	private _renderBody(files: readonly ISessionFile[]): void {
		consoleObservableLogger.debug(`>>> Entering _renderBody(files=${files})`);
		this._list.splice(0, this._list.length, files);
		consoleObservableLogger.debug(`<<< Exiting _renderBody(files=${files})`);
	}

	private async _openFile(file: ISessionFile, preserveFocus: boolean, pinned: boolean): Promise<void> {
		// Created and deleted files open normally; modified files open a diff
		// against their pre-session content when it is available and non-empty.
		if (file.operation === SessionFileOperation.Modified && file.originalUri && await this._hasContent(file.originalUri)) {
			await this._editorService.openEditor({
				original: { resource: file.originalUri },
				modified: { resource: file.uri },
				label: getDiffEditorLabel(file.uri, this._labelService),
				options: { preserveFocus, pinned },
			}, ACTIVE_GROUP);
			return;
		}

		await this._editorService.openEditor({
			resource: file.uri,
			options: { preserveFocus, pinned },
		}, ACTIVE_GROUP);
	}

	private async _hasContent(resource: URI): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering _hasContent(resource=${resource})`);
		try {
			const content = await this._fileService.readFile(resource);
			consoleObservableLogger.debug(`_hasContent(resource=${resource}): content → ${content}`);
			return content.value.byteLength > 0;
		} catch {
			consoleObservableLogger.debug(`<<< Exiting _hasContent(resource=${resource})`);
			return false;
		}
	}

	/** Open the file in a normal editor, ignoring the pre-session diff. */
	private _openFilePlain(file: ISessionFile): void {
		consoleObservableLogger.debug(`>>> Entering _openFilePlain(file=${file})`);
		void this._editorService.openEditor({ resource: file.uri }, ACTIVE_GROUP);
		consoleObservableLogger.debug(`<<< Exiting _openFilePlain(file=${file})`);
	}
}

function getSessionFileOperationLabel(operation: SessionFileOperation): string {
	switch (operation) {
		case SessionFileOperation.Created:
			return localize('sessionFiles.created', "Created");
		case SessionFileOperation.Modified:
			return localize('sessionFiles.modified', "Modified");
		case SessionFileOperation.Deleted:
			consoleObservableLogger.debug(`<<< Exiting getSessionFileOperationLabel(operation=${operation})`);
			return localize('sessionFiles.deleted', "Deleted");
	}
}

function getSessionFileTitle(file: ISessionFile, labelService: ILabelService): string {
	consoleObservableLogger.debug(`>>> Entering getSessionFileTitle(file=${file},labelService=${labelService})`);
	const path = labelService.getUriLabel(file.uri);
	consoleObservableLogger.debug(`getSessionFileTitle(file=${file},labelService=${labelService}): path → ${path}`);
	return localize('sessionFiles.title', "{0} ({1})", path, getSessionFileOperationLabel(file.operation));
}

function getDiffEditorLabel(uri: URI, labelService: ILabelService): string {
	consoleObservableLogger.debug(`>>> Entering getDiffEditorLabel(uri=${uri},labelService=${labelService})`);
	consoleObservableLogger.debug(`<<< Exiting getDiffEditorLabel(uri=${uri},labelService=${labelService})`);
	return localize('sessionFiles.diffLabel', "{0} (Session Changes)", basename(uri) || labelService.getUriLabel(uri));
}
