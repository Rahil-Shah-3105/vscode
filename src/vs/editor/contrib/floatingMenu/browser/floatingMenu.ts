consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Separator } from '../../../../base/common/actions.js';
import { h } from '../../../../base/browser/dom.js';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { autorun, constObservable, derived, IObservable, observableFromEvent } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { getActionBarActions, MenuEntryActionViewItem } from '../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { IMenuService, MenuId, MenuItemAction } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { ICodeEditor, OverlayWidgetPositionPreference } from '../../../browser/editorBrowser.js';
import { observableCodeEditor } from '../../../browser/observableCodeEditor.js';
import { IEditorContribution } from '../../../common/editorCommon.js';

export class FloatingEditorToolbar extends Disposable implements IEditorContribution {
	static readonly ID = 'editor.contrib.floatingToolbar';

	constructor(
		editor: ICodeEditor,
		@IInstantiationService instantiationService: IInstantiationService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IMenuService menuService: IMenuService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService})`);

		const editorObs = this._register(observableCodeEditor(editor));
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): editorObs → ${editorObs}`);
		const editorUriObs = derived(reader => editorObs.model.read(reader)?.uri);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): editorUriObs → ${editorUriObs}`);

		// Widget
		const widget = this._register(instantiationService.createInstance(
			FloatingEditorToolbarWidget,
			MenuId.EditorContent,
			editor.contextKeyService,
			editorUriObs));

		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): widget → ${widget}`);
		// Render widget
		this._register(autorun(reader => {
			const hasActions = widget.hasActions.read(reader);
			if (!hasActions) {
			consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService})`);
				return;
			}

			// Overlay widget
			reader.store.add(editorObs.createOverlayWidget({
				allowEditorOverflow: false,
				domNode: widget.element,
				minContentWidthInPx: constObservable(0),
				position: constObservable({
					preference: OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER
				})
			}));
		}));
	}
}

export class FloatingEditorToolbarWidget extends Disposable {
	readonly element: HTMLElement;
	readonly hasActions: IObservable<boolean>;

	constructor(
		_menuId: MenuId,
		_scopedContextKeyService: IContextKeyService,
		_toolbarContext: IObservable<URI | undefined>,
		@IInstantiationService instantiationService: IInstantiationService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IMenuService menuService: IMenuService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService})`);

		const menu = this._register(menuService.createMenu(_menuId, _scopedContextKeyService));
		consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): menu → ${menu}`);
		const menuGroupsObs = observableFromEvent(this, menu.onDidChange, () => menu.getActions());
		consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): menuGroupsObs → ${menuGroupsObs}`);

		const menuPrimaryActionsObs = derived(reader => {
			const menuGroups = menuGroupsObs.read(reader);
			const { primary } = getActionBarActions(menuGroups, () => true);
			return primary.filter(a => a.id !== Separator.ID);
		});

		this.hasActions = derived(reader => menuPrimaryActionsObs.read(reader).length > 0);

		this.element = h('div.floating-menu-overlay-widget').root;
		this._register(toDisposable(() => this.element.remove()));

		this._register(autorun(reader => {
			const primaryActions = menuPrimaryActionsObs.read(reader);
			consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): primaryActions → ${primaryActions}`);
			const hasActions = primaryActions.length > 0;
			consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): hasActions → ${hasActions}`);
			consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): hasActions → ${hasActions}`);
			const menuPrimaryActionId = hasActions ? primaryActions[0].id : undefined;

			const isSingleButton = primaryActions.length === 1;
			this.element.classList.toggle('single-button', isSingleButton);
			// Set height explicitly to ensure that the floating menu element
			// is rendered in the lower right corner at the correct position.
			this.element.style.height = isSingleButton ? '28px' : '26px';

			if (!hasActions) {
				return;
			}

			// Toolbar
			const toolbar = instantiationService.createInstance(MenuWorkbenchToolBar, this.element, _menuId, {
				actionViewItemProvider: (action, options) => {
					if (!(action instanceof MenuItemAction)) {
						return undefined;
					}

					return instantiationService.createInstance(class extends MenuEntryActionViewItem {
						override render(container: HTMLElement): void {
							super.render(container);

							// Highlight primary action
							if (action.id === menuPrimaryActionId) {
								consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
								this.element?.classList.add('primary');
								consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
							}
						}

						protected override updateLabel(): void {
							const keybinding = keybindingService.lookupKeybinding(action.id);
							consoleObservableLogger.debug(`updateLabel(): keybinding → ${keybinding}`);
							const keybindingLabel = keybinding ? keybinding.getLabel() : undefined;
							consoleObservableLogger.debug(`updateLabel(): keybindingLabel → ${keybindingLabel}`);

							if (this.options.label && this.label) {
								consoleObservableLogger.debug('>>> Entering updateLabel()');
								this.label.textContent = keybindingLabel
									? `${this._commandAction.label} (${keybindingLabel})`
									: this._commandAction.label;
							}
						}
					}, action, { ...options, keybindingNotRenderedWithLabel: true });
				},
				hiddenItemStrategy: HiddenItemStrategy.Ignore,
				menuOptions: {
					shouldForwardArgs: true
				},
				telemetrySource: 'editor.overlayToolbar',
				toolbarOptions: {
					primaryGroup: () => true,
					useSeparatorsInPrimaryActions: true
				},
			});

			consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): toolbar → ${toolbar}`);
			reader.store.add(toolbar);
			reader.store.add(autorun(reader => {
				const context = _toolbarContext.read(reader);
				toolbar.context = context;
				consoleObservableLogger.debug(`constructor(_menuId=${_menuId},_scopedContextKeyService=${_scopedContextKeyService},_toolbarContext=${_toolbarContext},instantiationService=${instantiationService},keybindingService=${keybindingService},menuService=${menuService}): toolbar.context → ${toolbar.context}`);
			}));
		}));
	}
}
