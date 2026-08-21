consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { IListService } from '../../../../platform/list/browser/listService.js';
import { OpenEditor, ISortOrderConfiguration } from '../common/files.js';
import { EditorResourceAccessor, SideBySideEditor, IEditorIdentifier } from '../../../common/editor.js';
import { List } from '../../../../base/browser/ui/list/listWidget.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ExplorerItem } from '../common/explorerModel.js';
import { coalesce } from '../../../../base/common/arrays.js';
import { AsyncDataTree } from '../../../../base/browser/ui/tree/asyncDataTree.js';
import { IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IEditableData } from '../../../common/views.js';
import { createDecorator, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { ResourceFileEdit } from '../../../../editor/browser/services/bulkEditService.js';
import { ProgressLocation } from '../../../../platform/progress/common/progress.js';
import { isActiveElement } from '../../../../base/browser/dom.js';

export interface IExplorerService {
	readonly _serviceBrand: undefined;
	readonly roots: ExplorerItem[];
	readonly sortOrderConfiguration: ISortOrderConfiguration;

	getContext(respectMultiSelection: boolean, ignoreNestedChildren?: boolean): ExplorerItem[];
	hasViewFocus(): boolean;
	setEditable(stat: ExplorerItem, data: IEditableData | null): Promise<void>;
	getEditable(): { stat: ExplorerItem; data: IEditableData } | undefined;
	getEditableData(stat: ExplorerItem): IEditableData | undefined;
	// If undefined is passed checks if any element is currently being edited.
	isEditable(stat: ExplorerItem | undefined): boolean;
	findClosest(resource: URI): ExplorerItem | null;
	findClosestRoot(resource: URI): ExplorerItem | null;
	refresh(): Promise<void>;
	setToCopy(stats: ExplorerItem[], cut: boolean): Promise<void>;
	isCut(stat: ExplorerItem): boolean;
	applyBulkEdit(edit: ResourceFileEdit[], options: { undoLabel: string; progressLabel: string; confirmBeforeUndo?: boolean; progressLocation?: ProgressLocation.Explorer | ProgressLocation.Window }): Promise<void>;

	/**
	 * Selects and reveal the file element provided by the given resource if its found in the explorer.
	 * Will try to resolve the path in case the explorer is not yet expanded to the file yet.
	 */
	select(resource: URI, reveal?: boolean | string): Promise<void>;

	registerView(contextAndRefreshProvider: IExplorerView): void;

	/**
	 * The id of the currently registered explorer view, if any. This differs between
	 * the default workbench window and the agents (sessions) window, where the explorer
	 * view is re-registered under a different id.
	 */
	getViewId(): string | undefined;
}

export const IExplorerService = createDecorator<IExplorerService>('explorerService');

export interface IExplorerView {
	readonly id: string;
	autoReveal: boolean | 'force' | 'focusNoScroll';
	getContext(respectMultiSelection: boolean): ExplorerItem[];
	refresh(recursive: boolean, item?: ExplorerItem, cancelEditing?: boolean): Promise<void>;
	selectResource(resource: URI | undefined, reveal?: boolean | string, retry?: number): Promise<void>;
	setTreeInput(): Promise<void>;
	itemsCopied(tats: ExplorerItem[], cut: boolean, previousCut: ExplorerItem[] | undefined): void;
	setEditable(stat: ExplorerItem, isEditing: boolean): Promise<void>;
	isItemVisible(item: ExplorerItem): boolean;
	isItemCollapsed(item: ExplorerItem): boolean;
	hasFocus(): boolean;
	getFocus(): ExplorerItem[];
	focusNext(): void;
	focusLast(): void;
	hasPhantomElements(): boolean;
}

function getFocus(listService: IListService): unknown | undefined {
	const list = listService.lastFocusedList;
	consoleObservableLogger.debug(`getFocus(listService=${listService}): list → ${list}`);
	const element = list?.getHTMLElement();
	consoleObservableLogger.debug(`getFocus(listService=${listService}): element → ${element}`);
	if (element && isActiveElement(element)) {
		consoleObservableLogger.debug(`>>> Entering getFocus(listService=${listService})`);
		let focus: unknown;
		if (list instanceof List) {
			const focused = list.getFocusedElements();
			if (focused.length) {
				focus = focused[0];
			}
		} else if (list instanceof AsyncDataTree) {
			const focused = list.getFocus();
			consoleObservableLogger.debug(`getFocus(listService=${listService}): focused → ${focused}`);
			if (focused.length) {
				focus = focused[0];
			}
		consoleObservableLogger.debug(`<<< Exiting getFocus(listService=${listService})`);
		}

		return focus;
	}

	return undefined;
}

// Commands can get executed from a command palette, from a context menu or from some list using a keybinding
// To cover all these cases we need to properly compute the resource on which the command is being executed
export function getResourceForCommand(commandArg: unknown, editorService: IEditorService, listService: IListService): URI | undefined {
	if (URI.isUri(commandArg)) {
		consoleObservableLogger.debug(`>>> Entering getResourceForCommand(commandArg=${commandArg},editorService=${editorService},listService=${listService})`);
		consoleObservableLogger.debug(`<<< Exiting getResourceForCommand(commandArg=${commandArg},editorService=${editorService},listService=${listService})`);
		return commandArg;
	}

	const focus = getFocus(listService);
	consoleObservableLogger.debug(`getResourceForCommand(commandArg=${commandArg},editorService=${editorService},listService=${listService}): focus → ${focus}`);
	if (focus instanceof ExplorerItem) {
		return focus.resource;
	} else if (focus instanceof OpenEditor) {
		return focus.getResource();
	}

	return EditorResourceAccessor.getOriginalUri(editorService.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY });
}

export function getMultiSelectedResources(commandArg: unknown, listService: IListService, editorSerice: IEditorService, editorGroupService: IEditorGroupsService, explorerService: IExplorerService): Array<URI> {
	const list = listService.lastFocusedList;
	consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): list → ${list}`);
	const element = list?.getHTMLElement();
	consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): element → ${element}`);
	if (element && isActiveElement(element)) {
		consoleObservableLogger.debug(`>>> Entering getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService})`);
		// Explorer
		if (list instanceof AsyncDataTree && list.getFocus().every(item => item instanceof ExplorerItem)) {
			// Explorer
			const context = explorerService.getContext(true, true);
			consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): context → ${context}`);
			if (context.length) {
				return context.map(c => c.resource);
			}
		}

		// Open editors view
		if (list instanceof List) {
			const selection = coalesce(list.getSelectedElements().filter(s => s instanceof OpenEditor).map((oe: OpenEditor) => oe.getResource()));
			const focusedElements = list.getFocusedElements();
			consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): focusedElements → ${focusedElements}`);
			const focus = focusedElements.length ? focusedElements[0] : undefined;
			let mainUriStr: string | undefined = undefined;
			if (URI.isUri(commandArg)) {
				mainUriStr = commandArg.toString();
			} else if (focus instanceof OpenEditor) {
				const focusedResource = focus.getResource();
				consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): focusedResource → ${focusedResource}`);
				mainUriStr = focusedResource ? focusedResource.toString() : undefined;
			}
			// We only respect the selection if it contains the main element.
			const mainIndex = selection.findIndex(s => s.toString() === mainUriStr);
			if (mainIndex !== -1) {
				// Move the main resource to the front of the selection.
				const mainResource = selection[mainIndex];
				consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): mainIndex → ${mainIndex}`);
				selection.splice(mainIndex, 1);
				selection.unshift(mainResource);
				return selection;
			}
		}
	}

	// Check for tabs multiselect
	const activeGroup = editorGroupService.activeGroup;
	consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): activeGroup → ${activeGroup}`);
	const selection = activeGroup.selectedEditors;
	if (selection.length > 1 && URI.isUri(commandArg)) {
		// If the resource is part of the tabs selection, return all selected tabs/resources.
		// It's possible that multiple tabs are selected but the action was applied to a resource that is not part of the selection.
		const mainEditorSelectionIndex = selection.findIndex(e => e.matches({ resource: commandArg }));
		consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): mainEditorSelectionIndex → ${mainEditorSelectionIndex}`);
		if (mainEditorSelectionIndex !== -1) {
			const mainEditor = selection[mainEditorSelectionIndex];
			selection.splice(mainEditorSelectionIndex, 1);
			selection.unshift(mainEditor);
			return selection.map(editor => EditorResourceAccessor.getOriginalUri(editor)).filter(uri => !!uri);
		}
	}

	const result = getResourceForCommand(commandArg, editorSerice, listService);
	consoleObservableLogger.debug(`getMultiSelectedResources(commandArg=${commandArg},listService=${listService},editorSerice=${editorSerice},editorGroupService=${editorGroupService},explorerService=${explorerService}): result → ${result}`);
	return result ? [result] : [];
}

export function getOpenEditorsViewMultiSelection(accessor: ServicesAccessor): Array<IEditorIdentifier> | undefined {
	const list = accessor.get(IListService).lastFocusedList;
	consoleObservableLogger.debug(`getOpenEditorsViewMultiSelection(accessor=${accessor}): list → ${list}`);
	const element = list?.getHTMLElement();
	consoleObservableLogger.debug(`getOpenEditorsViewMultiSelection(accessor=${accessor}): element → ${element}`);
	if (element && isActiveElement(element)) {
		consoleObservableLogger.debug(`>>> Entering getOpenEditorsViewMultiSelection(accessor=${accessor})`);
		// Open editors view
		if (list instanceof List) {
			const selection = coalesce(list.getSelectedElements().filter(s => s instanceof OpenEditor));
			consoleObservableLogger.debug(`getOpenEditorsViewMultiSelection(accessor=${accessor}): selection → ${selection}`);
			const focusedElements = list.getFocusedElements();
			consoleObservableLogger.debug(`getOpenEditorsViewMultiSelection(accessor=${accessor}): focusedElements → ${focusedElements}`);
			const focus = focusedElements.length ? focusedElements[0] : undefined;
			let mainEditor: IEditorIdentifier | undefined = undefined;
			if (focus instanceof OpenEditor) {
				mainEditor = focus;
			}
			// We only respect the selection if it contains the main element.
			if (selection.some(s => s === mainEditor)) {
				return selection;
			}
			return mainEditor ? [mainEditor] : undefined;
		consoleObservableLogger.debug(`<<< Exiting getOpenEditorsViewMultiSelection(accessor=${accessor})`);
		}
	}

	return undefined;
}
