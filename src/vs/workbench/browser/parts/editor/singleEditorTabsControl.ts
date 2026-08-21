/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/singleeditortabscontrol.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { EditorResourceAccessor, Verbosity, IEditorPartOptions, SideBySideEditor, preventEditorClose, EditorCloseMethod, IToolbarActions, EditorInputCapabilities } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { EditorTabsControl } from './editorTabsControl.js';
import { ResourceLabel, IResourceLabel } from '../../labels.js';
import { TAB_ACTIVE_FOREGROUND, TAB_UNFOCUSED_ACTIVE_FOREGROUND } from '../../../common/theme.js';
import { EventType as TouchEventType, GestureEvent, Gesture } from '../../../../base/browser/touch.js';
import { addDisposableListener, EventType, EventHelper, Dimension, isAncestor, DragAndDropObserver, isHTMLElement, $ } from '../../../../base/browser/dom.js';
import { CLOSE_EDITOR_COMMAND_ID, UNLOCK_GROUP_COMMAND_ID } from './editorCommands.js';
import { Color } from '../../../../base/common/color.js';
import { assertReturnsDefined, assertReturnsAllDefined } from '../../../../base/common/types.js';
import { equals } from '../../../../base/common/objects.js';
import { toDisposable } from '../../../../base/common/lifecycle.js';
import { defaultBreadcrumbsWidgetStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IEditorTitleControlDimensions } from './editorTitleControl.js';
import { BreadcrumbsControlFactory } from './breadcrumbsControl.js';

interface IRenderedEditorLabel {
	readonly editor?: EditorInput;
	readonly pinned: boolean;
}

export class SingleEditorTabsControl extends EditorTabsControl {

	private titleContainer: HTMLElement | undefined;
	private editorLabel: IResourceLabel | undefined;
	private activeLabel: IRenderedEditorLabel = Object.create(null);

	private breadcrumbsControlFactory: BreadcrumbsControlFactory | undefined;
	private get breadcrumbsControl() { return this.breadcrumbsControlFactory?.control; }

	protected override create(parent: HTMLElement): HTMLElement {
		super.create(parent);

		const titleContainer = this.titleContainer = parent;
		consoleObservableLogger.debug(`create(parent=${parent}): titleContainer → ${titleContainer}`);
		consoleObservableLogger.debug(`create(parent=${parent}): titleContainer.draggable → ${titleContainer.draggable}`);
		titleContainer.draggable = true;

		// Container listeners
		this.registerContainerListeners(titleContainer);

		// Gesture Support
		this._register(Gesture.addTarget(titleContainer));

		const labelContainer = $('.label-container');
		consoleObservableLogger.debug(`create(parent=${parent}): labelContainer → ${labelContainer}`);
		titleContainer.appendChild(labelContainer);

		// Editor Label
		this.editorLabel = this._register(this.instantiationService.createInstance(ResourceLabel, labelContainer, {})).element;
		this._register(addDisposableListener(this.editorLabel.element, EventType.CLICK, e => this.onTitleLabelClick(e)));

		if (!this.breadcrumbsInHeader) {
			consoleObservableLogger.debug(`>>> Entering create(parent=${parent})`);
			this.breadcrumbsControlFactory = this._register(this.instantiationService.createInstance(BreadcrumbsControlFactory, labelContainer, this.groupView, {
				showFileIcons: false,
				showSymbolIcons: true,
				showDecorationColors: false,
				widgetStyles: { ...defaultBreadcrumbsWidgetStyles, breadcrumbsBackground: Color.transparent.toString() },
				showPlaceholder: false,
				dragEditor: true,
			}));
			consoleObservableLogger.debug(`<<< Exiting create(parent=${parent})`);
			this._register(this.breadcrumbsControlFactory.onDidEnablementChange(() => this.handleBreadcrumbsEnablementChange()));
		}
		titleContainer.classList.toggle('breadcrumbs', Boolean(this.breadcrumbsControl));
		this._register(toDisposable(() => titleContainer.classList.remove('breadcrumbs'))); // important to remove because the container is a shared dom node

		// Create editor actions toolbar
		this.createEditorActionsToolBar(titleContainer, ['title-actions']);

		if (this.menuIds?.tabsBarAddTab) {
			this.createAddTabControl(titleContainer, this.menuIds.tabsBarAddTab, this.editorLayoutActionsSeparator, true);
		}

		return titleContainer;
	}

	private registerContainerListeners(titleContainer: HTMLElement): void {

		// Drag & Drop support
		let lastDragEvent: DragEvent | undefined = undefined;
		let isNewWindowOperation = false;
		this._register(new DragAndDropObserver(titleContainer, {
			onDragStart: e => { isNewWindowOperation = this.onGroupDragStart(e, titleContainer); },
			onDrag: e => { lastDragEvent = e; },
			onDragEnd: e => { this.onGroupDragEnd(e, lastDragEvent, titleContainer, isNewWindowOperation); },
		}));

		// Pin on double click
		this._register(addDisposableListener(titleContainer, EventType.DBLCLICK, e => this.onTitleDoubleClick(e)));

		// Detect mouse click
		this._register(addDisposableListener(titleContainer, EventType.AUXCLICK, e => this.onTitleAuxClick(e)));

		// Detect touch
		this._register(addDisposableListener(titleContainer, TouchEventType.Tap, (e: GestureEvent) => this.onTitleTap(e)));

		// Context Menu
		for (const event of [EventType.CONTEXT_MENU, TouchEventType.Contextmenu]) {
			consoleObservableLogger.debug(`>>> Entering registerContainerListeners(titleContainer=${titleContainer})`);
			this._register(addDisposableListener(titleContainer, event, e => {
				if (this.tabsModel.activeEditor) {
					this.onTabContextMenu(this.tabsModel.activeEditor, e, titleContainer);
					consoleObservableLogger.debug(`<<< Exiting registerContainerListeners(titleContainer=${titleContainer})`);
				}
			}));
		}
	}

	private onTitleLabelClick(e: MouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering onTitleLabelClick(e=${e})`);
		EventHelper.stop(e, false);

		// delayed to let the onTitleClick() come first which can cause a focus change which can close quick access
		setTimeout(() => this.quickInputService.quickAccess.show());
		consoleObservableLogger.debug(`<<< Exiting onTitleLabelClick(e=${e})`);
	}

	private onTitleDoubleClick(e: MouseEvent): void {
		consoleObservableLogger.debug(`>>> Entering onTitleDoubleClick(e=${e})`);
		EventHelper.stop(e);

		this.groupView.pinEditor();
		consoleObservableLogger.debug(`<<< Exiting onTitleDoubleClick(e=${e})`);
	}

	private onTitleAuxClick(e: MouseEvent): void {
		if (e.button === 1 /* Middle Button */ && this.tabsModel.activeEditor) {
			consoleObservableLogger.debug(`>>> Entering onTitleAuxClick(e=${e})`);
			EventHelper.stop(e, true /* for https://github.com/microsoft/vscode/issues/56715 */);

			if (!this.tabsModel.activeEditor.hasCapability(EditorInputCapabilities.CannotClose) && !preventEditorClose(this.tabsModel, this.tabsModel.activeEditor, EditorCloseMethod.MOUSE, this.groupsView.partOptions)) {
				this.groupView.closeEditor(this.tabsModel.activeEditor);
				consoleObservableLogger.debug(`<<< Exiting onTitleAuxClick(e=${e})`);
			}
		}
	}

	private onTitleTap(e: GestureEvent): void {

		// We only want to open the quick access picker when
		// the tap occurred over the editor label, so we need
		// to check on the target
		// (https://github.com/microsoft/vscode/issues/107543)
		const target = e.initialTarget;
		if (!(isHTMLElement(target)) || !this.editorLabel || !isAncestor(target, this.editorLabel.element)) {
			consoleObservableLogger.debug(`>>> Entering onTitleTap(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onTitleTap(e=${e})`);
			return;
		}

		// TODO@rebornix gesture tap should open the quick access
		// editorGroupView will focus on the editor again when there
		// are mouse/pointer/touch down events we need to wait a bit as
		// `GesureEvent.Tap` is generated from `touchstart` and then
		// `touchend` events, which are not an atom event.
		setTimeout(() => this.quickInputService.quickAccess.show(), 50);
	}

	openEditor(editor: EditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering openEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting openEditor(editor=${editor})`);
		return this.doHandleOpenEditor();
	}

	openEditors(editors: EditorInput[]): boolean {
		consoleObservableLogger.debug(`>>> Entering openEditors(editors=${editors})`);
		consoleObservableLogger.debug(`<<< Exiting openEditors(editors=${editors})`);
		return this.doHandleOpenEditor();
	}

	private doHandleOpenEditor(): boolean {
		const activeEditorChanged = this.ifActiveEditorChanged(() => this.redraw());
		if (!activeEditorChanged) {
			consoleObservableLogger.debug('>>> Entering doHandleOpenEditor()');
			consoleObservableLogger.debug('<<< Exiting doHandleOpenEditor()');
			this.ifActiveEditorPropertiesChanged(() => this.redraw());
		}

		return activeEditorChanged;
	}

	beforeCloseEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering beforeCloseEditor(editor=${editor})`);
		// Nothing to do before closing an editor
		consoleObservableLogger.debug(`<<< Exiting beforeCloseEditor(editor=${editor})`);
	}

	closeEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering closeEditor(editor=${editor})`);
		this.ifActiveEditorChanged(() => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting closeEditor(editor=${editor})`);
	}

	closeEditors(editors: EditorInput[]): void {
		consoleObservableLogger.debug(`>>> Entering closeEditors(editors=${editors})`);
		this.ifActiveEditorChanged(() => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting closeEditors(editors=${editors})`);
	}

	moveEditor(editor: EditorInput, fromIndex: number, targetIndex: number): void {
		consoleObservableLogger.debug(`>>> Entering moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex})`);
		this.ifActiveEditorChanged(() => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex})`);
	}

	pinEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering pinEditor(editor=${editor})`);
		this.ifEditorIsActive(editor, () => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting pinEditor(editor=${editor})`);
	}

	stickEditor(editor: EditorInput): void { }

	unstickEditor(editor: EditorInput): void { }

	setActive(isActive: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setActive(isActive=${isActive})`);
		this.redraw();
		consoleObservableLogger.debug(`<<< Exiting setActive(isActive=${isActive})`);
	}

	updateEditorSelections(): void { }

	updateEditorLabel(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorLabel(editor=${editor})`);
		this.ifEditorIsActive(editor, () => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting updateEditorLabel(editor=${editor})`);
	}

	updateEditorCapabilities(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorCapabilities(editor=${editor})`);
		this.ifEditorIsActive(editor, () => this.redraw());
		consoleObservableLogger.debug(`<<< Exiting updateEditorCapabilities(editor=${editor})`);
	}

	updateEditorDirty(editor: EditorInput): void {
		this.ifEditorIsActive(editor, () => {
			consoleObservableLogger.debug(`>>> Entering updateEditorDirty(editor=${editor})`);
			const titleContainer = assertReturnsDefined(this.titleContainer);

			consoleObservableLogger.debug(`updateEditorDirty(editor=${editor}): titleContainer → ${titleContainer}`);
			// Signal dirty (unless saving)
			if (editor.isDirty() && !editor.isSaving()) {
				titleContainer.classList.add('dirty');
			}

			// Otherwise, clear dirty
			else {
				titleContainer.classList.remove('dirty');
				consoleObservableLogger.debug(`<<< Exiting updateEditorDirty(editor=${editor})`);
			}
		});
	}

	override updateOptions(oldOptions: IEditorPartOptions, newOptions: IEditorPartOptions): void {
		super.updateOptions(oldOptions, newOptions);

		if (oldOptions.labelFormat !== newOptions.labelFormat || !equals(oldOptions.decorations, newOptions.decorations)) {
			consoleObservableLogger.debug(`>>> Entering updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
			this.redraw();
			consoleObservableLogger.debug(`<<< Exiting updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
		}
	}

	override updateStyles(): void {
		consoleObservableLogger.debug('>>> Entering updateStyles()');
		this.redraw();
		consoleObservableLogger.debug('<<< Exiting updateStyles()');
	}

	protected handleBreadcrumbsEnablementChange(): void {
		consoleObservableLogger.debug('>>> Entering handleBreadcrumbsEnablementChange()');
		const titleContainer = assertReturnsDefined(this.titleContainer);
		consoleObservableLogger.debug(`handleBreadcrumbsEnablementChange(): titleContainer → ${titleContainer}`);
		titleContainer.classList.toggle('breadcrumbs', Boolean(this.breadcrumbsControl));

		this.redraw();
		consoleObservableLogger.debug('<<< Exiting handleBreadcrumbsEnablementChange()');
	}

	private ifActiveEditorChanged(fn: () => void): boolean {
		if (
			!this.activeLabel.editor && this.tabsModel.activeEditor || 						// active editor changed from null => editor
			this.activeLabel.editor && !this.tabsModel.activeEditor || 						// active editor changed from editor => null
			(!this.activeLabel.editor || !this.tabsModel.isActive(this.activeLabel.editor))	// active editor changed from editorA => editorB
		) {
			fn();

			return true;
		}

		return false;
	}

	private ifActiveEditorPropertiesChanged(fn: () => void): void {
		if (!this.activeLabel.editor || !this.tabsModel.activeEditor) {
			return; // need an active editor to check for properties changed
		}

		if (this.activeLabel.pinned !== this.tabsModel.isPinned(this.tabsModel.activeEditor)) {
			fn(); // only run if pinned state has changed
		}
	}

	private ifEditorIsActive(editor: EditorInput, fn: () => void): void {
		if (this.tabsModel.isActive(editor)) {
			fn();  // only run if editor is current active
		}
	}

	private redraw(): void {
		const editor = this.tabsModel.activeEditor ?? undefined;
		const options = this.groupsView.partOptions;

		const isEditorPinned = editor ? this.tabsModel.isPinned(editor) : false;
		const isGroupActive = this.groupsView.activeGroup === this.groupView;

		this.activeLabel = { editor, pinned: isEditorPinned };

		consoleObservableLogger.debug(`redraw(): this.activeLabel → ${this.activeLabel}`);
		// Update Breadcrumbs
		if (this.breadcrumbsControl) {
			consoleObservableLogger.debug('>>> Entering redraw()');
			if (isGroupActive) {
				this.breadcrumbsControl.update();
				this.breadcrumbsControl.domNode.classList.toggle('preview', !isEditorPinned);
			} else {
				this.breadcrumbsControl.hide();
			consoleObservableLogger.debug('<<< Exiting redraw()');
			}
		}

		// Clear if there is no editor
		const [titleContainer, editorLabel] = assertReturnsAllDefined(this.titleContainer, this.editorLabel);
		if (!editor) {
			titleContainer.classList.remove('dirty');
			editorLabel.clear();
			this.clearEditorActionsToolbar();
		}

		// Otherwise render it
		else {

			// Dirty state
			this.updateEditorDirty(editor);

			// Editor Label
			const { labelFormat } = this.groupsView.partOptions;
			let description: string;
			if (this.breadcrumbsInHeader || this.breadcrumbsControl && !this.breadcrumbsControl.isHidden()) {
				description = ''; // hide description when showing breadcrumbs
			} else if (labelFormat === 'default' && !isGroupActive) {
				description = ''; // hide description when group is not active and style is 'default'
			} else {
				description = editor.getDescription(this.getVerbosity(labelFormat)) || '';
			}

			editorLabel.setResource(
				{
					resource: EditorResourceAccessor.getOriginalUri(editor, { supportSideBySide: SideBySideEditor.BOTH }),
					name: editor.getName(),
					description
				},
				{
					title: this.getHoverTitle(editor),
					italic: !isEditorPinned,
					extraClasses: ['single-tab', 'title-label'].concat(editor.getLabelExtraClasses()),
					fileDecorations: {
						colors: Boolean(options.decorations?.colors),
						badges: Boolean(options.decorations?.badges)
					},
					icon: editor.getIcon(),
					hideIcon: options.showIcons === false,
				}
			);

			if (isGroupActive) {
				titleContainer.style.color = this.getColor(TAB_ACTIVE_FOREGROUND) || '';
			} else {
				titleContainer.style.color = this.getColor(TAB_UNFOCUSED_ACTIVE_FOREGROUND) || '';
			}

			// Update Editor Actions Toolbar
			this.updateEditorActionsToolbar();
		}
	}

	private getVerbosity(style: string | undefined): Verbosity {
		switch (style) {
			case 'short': return Verbosity.SHORT;
			case 'long': return Verbosity.LONG;
			default: return Verbosity.MEDIUM;
			consoleObservableLogger.debug(`<<< Exiting getVerbosity(style=${style})`);
		}
	}

	protected override prepareEditorActions(editorActions: IToolbarActions): IToolbarActions {
		const isGroupActive = this.groupsView.activeGroup === this.groupView;

		// Active: allow all actions
		if (isGroupActive) {
			consoleObservableLogger.debug(`>>> Entering prepareEditorActions(editorActions=${editorActions})`);
			consoleObservableLogger.debug(`<<< Exiting prepareEditorActions(editorActions=${editorActions})`);
			return editorActions;
		}

		// Inactive: only show "Close, "Unlock" and secondary actions
		else {
			return {
				primary: this.groupsView.partOptions.alwaysShowEditorActions ? editorActions.primary : editorActions.primary.filter(action => action.id === CLOSE_EDITOR_COMMAND_ID || action.id === UNLOCK_GROUP_COMMAND_ID),
				secondary: editorActions.secondary
			};
		}
	}

	protected override prepareEditorLayoutActions(editorActions: IToolbarActions): IToolbarActions {
		consoleObservableLogger.debug(`>>> Entering prepareEditorLayoutActions(editorActions=${editorActions})`);
		// Surface the editor layout actions (`MenuId.EditorTitleLayout`) even when tabs are
		// shown as a single tab. This menu is only populated by the Agents window (e.g. the
		// Maximize/Restore Editor Area actions), so showing it here has no effect on the
		// regular workbench where the menu is empty.
		consoleObservableLogger.debug(`<<< Exiting prepareEditorLayoutActions(editorActions=${editorActions})`);
		return editorActions;
	}

	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return this.tabHeight;
	}

	layout(dimensions: IEditorTitleControlDimensions): Dimension {
		consoleObservableLogger.debug(`>>> Entering layout(dimensions=${dimensions})`);
		this.breadcrumbsControl?.layout(undefined);

		consoleObservableLogger.debug(`<<< Exiting layout(dimensions=${dimensions})`);
		return new Dimension(dimensions.container.width, this.getHeight());
	}
}
