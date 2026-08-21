consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize2 } from '../../../nls.js';
import { IEditorGroupsService, GroupDirection, GroupLocation, IFindGroupScope } from '../../services/editor/common/editorGroupsService.js';
import { IWorkbenchLayoutService, Parts } from '../../services/layout/browser/layoutService.js';
import { Action2, IAction2Options, registerAction2 } from '../../../platform/actions/common/actions.js';
import { Categories } from '../../../platform/action/common/actionCommonCategories.js';
import { Direction } from '../../../base/browser/ui/grid/grid.js';
import { KeyCode, KeyMod } from '../../../base/common/keyCodes.js';
import { IEditorService } from '../../services/editor/common/editorService.js';
import { IPaneComposite } from '../../common/panecomposite.js';
import { IComposite } from '../../common/composite.js';
import { IPaneCompositePartService } from '../../services/panecomposite/browser/panecomposite.js';
import { ViewContainerLocation } from '../../common/views.js';
import { KeybindingWeight } from '../../../platform/keybinding/common/keybindingsRegistry.js';
import { ServicesAccessor } from '../../../platform/instantiation/common/instantiation.js';
import { getActiveWindow } from '../../../base/browser/dom.js';
import { isAuxiliaryWindow } from '../../../base/browser/window.js';

abstract class BaseNavigationAction extends Action2 {

	constructor(
		options: IAction2Options,
		protected direction: Direction
	) {
		super(options);
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},direction=${direction})`);
	}

	run(accessor: ServicesAccessor): void {
		const layoutService = accessor.get(IWorkbenchLayoutService);
		const editorGroupService = accessor.get(IEditorGroupsService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editorGroupService → ${editorGroupService}`);
		const paneCompositeService = accessor.get(IPaneCompositePartService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): paneCompositeService → ${paneCompositeService}`);

		const isEditorFocus = layoutService.hasFocus(Parts.EDITOR_PART);
		consoleObservableLogger.debug(`run(accessor=${accessor}): isEditorFocus → ${isEditorFocus}`);
		const isPanelFocus = layoutService.hasFocus(Parts.PANEL_PART);
		consoleObservableLogger.debug(`run(accessor=${accessor}): isPanelFocus → ${isPanelFocus}`);
		const isSidebarFocus = layoutService.hasFocus(Parts.SIDEBAR_PART);
		consoleObservableLogger.debug(`run(accessor=${accessor}): isSidebarFocus → ${isSidebarFocus}`);
		const isAuxiliaryBarFocus = layoutService.hasFocus(Parts.AUXILIARYBAR_PART);
		consoleObservableLogger.debug(`run(accessor=${accessor}): isAuxiliaryBarFocus → ${isAuxiliaryBarFocus}`);

		let neighborPart: Parts | undefined;
		if (isEditorFocus) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			const didNavigate = this.navigateAcrossEditorGroup(this.toGroupDirection(this.direction), editorGroupService);
			if (didNavigate) {
				consoleObservableLogger.debug(`run(accessor=${accessor}): didNavigate → ${didNavigate}`);
				return;
			}

			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			neighborPart = layoutService.getVisibleNeighborPart(Parts.EDITOR_PART, this.direction);
		}

		if (isPanelFocus) {
			neighborPart = layoutService.getVisibleNeighborPart(Parts.PANEL_PART, this.direction);
		}

		if (isSidebarFocus) {
			neighborPart = layoutService.getVisibleNeighborPart(Parts.SIDEBAR_PART, this.direction);
		}

		if (isAuxiliaryBarFocus) {
			neighborPart = neighborPart = layoutService.getVisibleNeighborPart(Parts.AUXILIARYBAR_PART, this.direction);
			consoleObservableLogger.debug(`run(accessor=${accessor}): neighborPart → ${neighborPart}`);
		}

		if (neighborPart === Parts.EDITOR_PART) {
			if (!this.navigateBackToEditorGroup(this.toGroupDirection(this.direction), editorGroupService)) {
				this.navigateToEditorGroup(this.direction === Direction.Right ? GroupLocation.FIRST : GroupLocation.LAST, editorGroupService);
			}
		} else if (neighborPart === Parts.SIDEBAR_PART) {
			this.navigateToSidebar(layoutService, paneCompositeService);
		} else if (neighborPart === Parts.PANEL_PART) {
			this.navigateToPanel(layoutService, paneCompositeService);
		} else if (neighborPart === Parts.AUXILIARYBAR_PART) {
			this.navigateToAuxiliaryBar(layoutService, paneCompositeService);
		}
	}

	private async navigateToPanel(layoutService: IWorkbenchLayoutService, paneCompositeService: IPaneCompositePartService): Promise<IComposite | boolean> {
		if (!layoutService.isVisible(Parts.PANEL_PART)) {
			consoleObservableLogger.debug(`>>> Entering navigateToPanel(layoutService=${layoutService},paneCompositeService=${paneCompositeService})`);
			consoleObservableLogger.debug(`<<< Exiting navigateToPanel(layoutService=${layoutService},paneCompositeService=${paneCompositeService})`);
			return false;
		}

		const activePanel = paneCompositeService.getActivePaneComposite(ViewContainerLocation.Panel);
		consoleObservableLogger.debug(`navigateToPanel(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activePanel → ${activePanel}`);
		if (!activePanel) {
			return false;
		}

		const activePanelId = activePanel.getId();
		consoleObservableLogger.debug(`navigateToPanel(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activePanelId → ${activePanelId}`);

		const res = await paneCompositeService.openPaneComposite(activePanelId, ViewContainerLocation.Panel, true);
		consoleObservableLogger.debug(`navigateToPanel(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): res → ${res}`);
		if (!res) {
			return false;
		}

		return res;
	}

	private async navigateToSidebar(layoutService: IWorkbenchLayoutService, paneCompositeService: IPaneCompositePartService): Promise<IPaneComposite | boolean> {
		if (!layoutService.isVisible(Parts.SIDEBAR_PART)) {
			consoleObservableLogger.debug(`>>> Entering navigateToSidebar(layoutService=${layoutService},paneCompositeService=${paneCompositeService})`);
			return false;
		}

		const activeViewlet = paneCompositeService.getActivePaneComposite(ViewContainerLocation.Sidebar);
		consoleObservableLogger.debug(`navigateToSidebar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activeViewlet → ${activeViewlet}`);
		if (!activeViewlet) {
			return false;
		}
		const activeViewletId = activeViewlet.getId();
		consoleObservableLogger.debug(`navigateToSidebar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activeViewletId → ${activeViewletId}`);

		const viewlet = await paneCompositeService.openPaneComposite(activeViewletId, ViewContainerLocation.Sidebar, true);
		consoleObservableLogger.debug(`navigateToSidebar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): viewlet → ${viewlet}`);
		return !!viewlet;
	}

	private async navigateToAuxiliaryBar(layoutService: IWorkbenchLayoutService, paneCompositeService: IPaneCompositePartService): Promise<IComposite | boolean> {
		if (!layoutService.isVisible(Parts.AUXILIARYBAR_PART)) {
			consoleObservableLogger.debug(`>>> Entering navigateToAuxiliaryBar(layoutService=${layoutService},paneCompositeService=${paneCompositeService})`);
			consoleObservableLogger.debug(`<<< Exiting navigateToAuxiliaryBar(layoutService=${layoutService},paneCompositeService=${paneCompositeService})`);
			return false;
		}

		const activePanel = paneCompositeService.getActivePaneComposite(ViewContainerLocation.AuxiliaryBar);
		consoleObservableLogger.debug(`navigateToAuxiliaryBar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activePanel → ${activePanel}`);
		if (!activePanel) {
			return false;
		}

		const activePanelId = activePanel.getId();
		consoleObservableLogger.debug(`navigateToAuxiliaryBar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): activePanelId → ${activePanelId}`);

		const res = await paneCompositeService.openPaneComposite(activePanelId, ViewContainerLocation.AuxiliaryBar, true);
		consoleObservableLogger.debug(`navigateToAuxiliaryBar(layoutService=${layoutService},paneCompositeService=${paneCompositeService}): res → ${res}`);
		if (!res) {
			return false;
		}

		return res;
	}

	private navigateAcrossEditorGroup(direction: GroupDirection, editorGroupService: IEditorGroupsService): boolean {
		consoleObservableLogger.debug(`>>> Entering navigateAcrossEditorGroup(direction=${direction},editorGroupService=${editorGroupService})`);
		consoleObservableLogger.debug(`<<< Exiting navigateAcrossEditorGroup(direction=${direction},editorGroupService=${editorGroupService})`);
		return this.doNavigateToEditorGroup({ direction }, editorGroupService);
	}

	private navigateToEditorGroup(location: GroupLocation, editorGroupService: IEditorGroupsService): boolean {
		consoleObservableLogger.debug(`>>> Entering navigateToEditorGroup(location=${location},editorGroupService=${editorGroupService})`);
		consoleObservableLogger.debug(`<<< Exiting navigateToEditorGroup(location=${location},editorGroupService=${editorGroupService})`);
		return this.doNavigateToEditorGroup({ location }, editorGroupService);
	}

	private navigateBackToEditorGroup(direction: GroupDirection, editorGroupService: IEditorGroupsService): boolean {
		if (!editorGroupService.activeGroup) {
			consoleObservableLogger.debug(`>>> Entering navigateBackToEditorGroup(direction=${direction},editorGroupService=${editorGroupService})`);
			consoleObservableLogger.debug(`<<< Exiting navigateBackToEditorGroup(direction=${direction},editorGroupService=${editorGroupService})`);
			return false;
		}

		const oppositeDirection = this.toOppositeDirection(direction);
		consoleObservableLogger.debug(`navigateBackToEditorGroup(direction=${direction},editorGroupService=${editorGroupService}): oppositeDirection → ${oppositeDirection}`);

		// Check to see if there is a group in between the last
		// active group and the direction of movement

		const groupInBetween = editorGroupService.findGroup({ direction: oppositeDirection }, editorGroupService.activeGroup);
		if (!groupInBetween) {

			// No group in between means we can return
			// focus to the last active editor group

			editorGroupService.activeGroup.focus();
			return true;
		}

		return false;
	}

	private toGroupDirection(direction: Direction): GroupDirection {
		switch (direction) {
			case Direction.Down: return GroupDirection.DOWN;
			case Direction.Left: return GroupDirection.LEFT;
			case Direction.Right: return GroupDirection.RIGHT;
			case Direction.Up: return GroupDirection.UP;
			consoleObservableLogger.debug(`<<< Exiting toGroupDirection(direction=${direction})`);
		}
	}

	private toOppositeDirection(direction: GroupDirection): GroupDirection {
		switch (direction) {
			case GroupDirection.UP: return GroupDirection.DOWN;
			case GroupDirection.RIGHT: return GroupDirection.LEFT;
			case GroupDirection.LEFT: return GroupDirection.RIGHT;
			case GroupDirection.DOWN: return GroupDirection.UP;
			consoleObservableLogger.debug(`<<< Exiting toOppositeDirection(direction=${direction})`);
		}
	}

	private doNavigateToEditorGroup(scope: IFindGroupScope, editorGroupService: IEditorGroupsService): boolean {
		const targetGroup = editorGroupService.findGroup(scope, editorGroupService.activeGroup);
		if (targetGroup) {
			consoleObservableLogger.debug(`>>> Entering doNavigateToEditorGroup(scope=${scope},editorGroupService=${editorGroupService})`);
			consoleObservableLogger.debug(`<<< Exiting doNavigateToEditorGroup(scope=${scope},editorGroupService=${editorGroupService})`);
			targetGroup.focus();

			return true;
		}

		return false;
	}
}

registerAction2(class extends BaseNavigationAction {

	constructor() {
		super({
			id: 'workbench.action.navigateLeft',
			title: localize2('navigateLeft', 'Navigate to the View on the Left'),
			category: Categories.View,
			f1: true
		}, Direction.Left);
	}
});

registerAction2(class extends BaseNavigationAction {

	constructor() {
		super({
			id: 'workbench.action.navigateRight',
			title: localize2('navigateRight', 'Navigate to the View on the Right'),
			category: Categories.View,
			f1: true
		}, Direction.Right);
	}
});

registerAction2(class extends BaseNavigationAction {

	constructor() {
		super({
			id: 'workbench.action.navigateUp',
			title: localize2('navigateUp', 'Navigate to the View Above'),
			category: Categories.View,
			f1: true
		}, Direction.Up);
	}
});

registerAction2(class extends BaseNavigationAction {

	constructor() {
		super({
			id: 'workbench.action.navigateDown',
			title: localize2('navigateDown', 'Navigate to the View Below'),
			category: Categories.View,
			f1: true
		}, Direction.Down);
	}
});

abstract class BaseFocusAction extends Action2 {

	constructor(
		options: IAction2Options,
		private readonly focusNext: boolean
	) {
		super(options);
	}

	run(accessor: ServicesAccessor): void {
		const layoutService = accessor.get(IWorkbenchLayoutService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): layoutService → ${layoutService}`);
		const editorService = accessor.get(IEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): editorService → ${editorService}`);

		this.focusNextOrPreviousPart(layoutService, editorService, this.focusNext);
	}

	private findVisibleNeighbour(layoutService: IWorkbenchLayoutService, part: Parts, next: boolean): Parts {
		const activeWindow = getActiveWindow();
		consoleObservableLogger.debug(`findVisibleNeighbour(layoutService=${layoutService},part=${part},next=${next}): activeWindow → ${activeWindow}`);
		const windowIsAuxiliary = isAuxiliaryWindow(activeWindow);
		consoleObservableLogger.debug(`findVisibleNeighbour(layoutService=${layoutService},part=${part},next=${next}): windowIsAuxiliary → ${windowIsAuxiliary}`);

		let neighbour: Parts;
		if (windowIsAuxiliary) {
			consoleObservableLogger.debug(`>>> Entering findVisibleNeighbour(layoutService=${layoutService},part=${part},next=${next})`);
			switch (part) {
				case Parts.EDITOR_PART:
					neighbour = Parts.STATUSBAR_PART;
					break;
				default:
					neighbour = Parts.EDITOR_PART;
			consoleObservableLogger.debug(`<<< Exiting findVisibleNeighbour(layoutService=${layoutService},part=${part},next=${next})`);
			}
		} else {
			switch (part) {
				case Parts.EDITOR_PART:
					neighbour = next ? Parts.PANEL_PART : Parts.SIDEBAR_PART;
					break;
				case Parts.PANEL_PART:
					neighbour = next ? Parts.AUXILIARYBAR_PART : Parts.EDITOR_PART;
					break;
				case Parts.AUXILIARYBAR_PART:
					neighbour = next ? Parts.STATUSBAR_PART : Parts.PANEL_PART;
					break;
				case Parts.STATUSBAR_PART:
					neighbour = next ? Parts.ACTIVITYBAR_PART : Parts.AUXILIARYBAR_PART;
					break;
				case Parts.ACTIVITYBAR_PART:
					neighbour = next ? Parts.SIDEBAR_PART : Parts.STATUSBAR_PART;
					break;
				case Parts.SIDEBAR_PART:
					neighbour = next ? Parts.EDITOR_PART : Parts.ACTIVITYBAR_PART;
					break;
				default:
					neighbour = Parts.EDITOR_PART;
			}
		}

		if (layoutService.isVisible(neighbour, activeWindow) || neighbour === Parts.EDITOR_PART) {
			return neighbour;
		}

		return this.findVisibleNeighbour(layoutService, neighbour, next);
	}

	private focusNextOrPreviousPart(layoutService: IWorkbenchLayoutService, editorService: IEditorService, next: boolean): void {
		let currentlyFocusedPart: Parts | undefined;
		if (editorService.activeEditorPane?.hasFocus() || layoutService.hasFocus(Parts.EDITOR_PART)) {
			consoleObservableLogger.debug(`>>> Entering focusNextOrPreviousPart(layoutService=${layoutService},editorService=${editorService},next=${next})`);
			consoleObservableLogger.debug(`<<< Exiting focusNextOrPreviousPart(layoutService=${layoutService},editorService=${editorService},next=${next})`);
			currentlyFocusedPart = Parts.EDITOR_PART;
		} else if (layoutService.hasFocus(Parts.ACTIVITYBAR_PART)) {
			currentlyFocusedPart = Parts.ACTIVITYBAR_PART;
		} else if (layoutService.hasFocus(Parts.STATUSBAR_PART)) {
			currentlyFocusedPart = Parts.STATUSBAR_PART;
		} else if (layoutService.hasFocus(Parts.SIDEBAR_PART)) {
			currentlyFocusedPart = Parts.SIDEBAR_PART;
		} else if (layoutService.hasFocus(Parts.AUXILIARYBAR_PART)) {
			currentlyFocusedPart = Parts.AUXILIARYBAR_PART;
		} else if (layoutService.hasFocus(Parts.PANEL_PART)) {
			currentlyFocusedPart = Parts.PANEL_PART;
		}

		layoutService.focusPart(currentlyFocusedPart ? this.findVisibleNeighbour(layoutService, currentlyFocusedPart, next) : Parts.EDITOR_PART, getActiveWindow());
	}
}

registerAction2(class extends BaseFocusAction {

	constructor() {
		super({
			id: 'workbench.action.focusNextPart',
			title: localize2('focusNextPart', 'Focus Next Part'),
			category: Categories.View,
			f1: true,
			keybinding: {
				primary: KeyCode.F6,
				weight: KeybindingWeight.WorkbenchContrib
			}
		}, true);
	}
});

registerAction2(class extends BaseFocusAction {

	constructor() {
		super({
			id: 'workbench.action.focusPreviousPart',
			title: localize2('focusPreviousPart', 'Focus Previous Part'),
			category: Categories.View,
			f1: true,
			keybinding: {
				primary: KeyMod.Shift | KeyCode.F6,
				weight: KeybindingWeight.WorkbenchContrib
			}
		}, false);
	}
});
