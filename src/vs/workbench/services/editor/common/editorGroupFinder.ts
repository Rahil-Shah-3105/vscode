consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { EditorActivation } from '../../../../platform/editor/common/editor.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { EditorInputWithOptions, isEditorInputWithOptions, IUntypedEditorInput, isEditorInput, EditorInputCapabilities } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorGroup, GroupsOrder, preferredSideBySideGroupDirection, IEditorGroupsService, IModalEditorPart } from './editorGroupsService.js';
import { AUX_WINDOW_GROUP, AUX_WINDOW_GROUP_TYPE, MODAL_GROUP, MODAL_GROUP_TYPE, PreferredGroup, SIDE_GROUP, USE_MODAL_EDITOR_SETTING, UseModalEditorMode } from './editorService.js';

type FindGroupResult = Promise<[IEditorGroup, EditorActivation | undefined]> | [IEditorGroup, EditorActivation | undefined];

/**
 * Finds the target `IEditorGroup` given the instructions provided
 * that is best for the editor and matches the preferred group if
 * possible.
 */
export function findGroup(accessor: ServicesAccessor, editor: IUntypedEditorInput, preferredGroup: Exclude<PreferredGroup, AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE> | undefined): FindGroupResult;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions, preferredGroup: Exclude<PreferredGroup, AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE> | undefined): FindGroupResult;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: Exclude<PreferredGroup, AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE> | undefined): FindGroupResult;
export function findGroup(accessor: ServicesAccessor, editor: IUntypedEditorInput, preferredGroup: AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE): Promise<[IEditorGroup, EditorActivation | undefined]>;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions, preferredGroup: AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE): Promise<[IEditorGroup, EditorActivation | undefined]>;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: AUX_WINDOW_GROUP_TYPE | MODAL_GROUP_TYPE): Promise<[IEditorGroup, EditorActivation | undefined]>;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: PreferredGroup | undefined): FindGroupResult;
export function findGroup(accessor: ServicesAccessor, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: PreferredGroup | undefined): FindGroupResult {
	const editorGroupService = accessor.get(IEditorGroupsService);
	consoleObservableLogger.debug(`findGroup(accessor=${accessor},editor=${editor},preferredGroup=${preferredGroup}): editorGroupService → ${editorGroupService}`);
	const configurationService = accessor.get(IConfigurationService);
	consoleObservableLogger.debug(`findGroup(accessor=${accessor},editor=${editor},preferredGroup=${preferredGroup}): configurationService → ${configurationService}`);

	const group = doFindGroup(editor, preferredGroup, editorGroupService, configurationService);
	consoleObservableLogger.debug(`findGroup(accessor=${accessor},editor=${editor},preferredGroup=${preferredGroup}): group → ${group}`);
	if (group instanceof Promise) {
		consoleObservableLogger.debug(`>>> Entering findGroup(accessor=${accessor},editor=${editor},preferredGroup=${preferredGroup})`);
	consoleObservableLogger.debug(`<<< Exiting findGroup(accessor=${accessor},editor=${editor},preferredGroup=${preferredGroup})`);
		return group.then(group => handleGroupResult(group, editor, preferredGroup, editorGroupService, configurationService));
	}

	return handleGroupResult(group, editor, preferredGroup, editorGroupService, configurationService);
}

function handleGroupResult(group: IEditorGroup, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: PreferredGroup | undefined, editorGroupService: IEditorGroupsService, configurationService: IConfigurationService): FindGroupResult {
	const modalEditorPart = editorGroupService.activeModalEditorPart;
	consoleObservableLogger.debug(`handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService}): modalEditorPart → ${modalEditorPart}`);
	const modalEditorMode = configurationService.getValue<UseModalEditorMode>(USE_MODAL_EDITOR_SETTING);
	consoleObservableLogger.debug(`handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService}): modalEditorMode → ${modalEditorMode}`);
	const editorInput = isEditorInputWithOptions(editor) ? editor.editor : isEditorInput(editor) ? editor : undefined;
	consoleObservableLogger.debug(`handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService}): editorInput → ${editorInput}`);
	// The `RequiresModal` capability is honored unless the user has explicitly
	// disabled modal editors via `workbench.editor.useModal: 'off'`, in which
	// case the user preference wins.
	const requiresModal = editorInput instanceof EditorInput && editorInput.hasCapability(EditorInputCapabilities.RequiresModal) && modalEditorMode !== 'off';
	consoleObservableLogger.debug(`handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService}): requiresModal → ${requiresModal}`);
	if (modalEditorPart && preferredGroup !== MODAL_GROUP && modalEditorMode !== 'all' && !requiresModal) {
		consoleObservableLogger.debug(`>>> Entering handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService})`);
		// Only allow to open in modal group if MODAL_GROUP is explicitly requested
		// or when the setting is configured to open all editors modal or when the
		consoleObservableLogger.debug(`<<< Exiting handleGroupResult(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService})`);
		// editor has the RequiresModal capability.
		return handleModalEditorPart(group, editor, modalEditorPart, editorGroupService, preferredGroup);
	}

	return handleGroupActivation(group, editor, preferredGroup, editorGroupService);
}

async function handleModalEditorPart(group: IEditorGroup, editor: EditorInputWithOptions | IUntypedEditorInput, modalEditorPart: IModalEditorPart, editorGroupService: IEditorGroupsService, preferredGroup: PreferredGroup | undefined): Promise<[IEditorGroup, EditorActivation | undefined]> {
	const options = editor.options;

	// If the resolved group is part of the modal, redirect
	// to the main window active group instead
	if (modalEditorPart.groups.some(modalGroup => modalGroup.id === group.id)) {
		consoleObservableLogger.debug(`>>> Entering handleModalEditorPart(group=${group},editor=${editor},modalEditorPart=${modalEditorPart},editorGroupService=${editorGroupService},preferredGroup=${preferredGroup})`);
		consoleObservableLogger.debug(`<<< Exiting handleModalEditorPart(group=${group},editor=${editor},modalEditorPart=${modalEditorPart},editorGroupService=${editorGroupService},preferredGroup=${preferredGroup})`);
		group = editorGroupService.mainPart.activeGroup;
	}

	consoleObservableLogger.debug(`handleModalEditorPart(group=${group},editor=${editor},modalEditorPart=${modalEditorPart},editorGroupService=${editorGroupService},preferredGroup=${preferredGroup}): group → ${group}`);
	// Try to close the modal editor part unless preserveFocus is set
	if (!options?.preserveFocus) {
		await modalEditorPart.close();
	}

	return handleGroupActivation(group, editor, preferredGroup, editorGroupService);
}

function handleGroupActivation(group: IEditorGroup, editor: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: PreferredGroup | undefined, editorGroupService: IEditorGroupsService): [IEditorGroup, EditorActivation | undefined] {

	// Resolve editor activation strategy
	let activation: EditorActivation | undefined = undefined;
	if (
		editorGroupService.activeGroup !== group && 		// only if target group is not already active
		editor.options && !editor.options.inactive &&		// never for inactive editors
		editor.options.preserveFocus &&						// only if preserveFocus
		typeof editor.options.activation !== 'number' &&	// only if activation is not already defined (either true or false)
		preferredGroup !== SIDE_GROUP						// never for the SIDE_GROUP
	) {
		consoleObservableLogger.debug(`>>> Entering handleGroupActivation(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService})`);
		// If the resolved group is not the active one, we typically
		// want the group to become active. There are a few cases
		// where we stay away from encorcing this, e.g. if the caller
		// is already providing `activation`.
		//
		// Specifically for historic reasons we do not activate a
		// group is it is opened as `SIDE_GROUP` with `preserveFocus:true`.
		// repeated Alt-clicking of files in the explorer always open
		// into the same side group and not cause a group to be created each time.
		consoleObservableLogger.debug(`<<< Exiting handleGroupActivation(group=${group},editor=${editor},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService})`);
		activation = EditorActivation.ACTIVATE;
	}

	return [group, activation];
}

function doFindGroup(input: EditorInputWithOptions | IUntypedEditorInput, preferredGroup: PreferredGroup | undefined, editorGroupService: IEditorGroupsService, configurationService: IConfigurationService): Promise<IEditorGroup> | IEditorGroup {
	let group: Promise<IEditorGroup> | IEditorGroup | undefined;
	const editor = isEditorInputWithOptions(input) ? input.editor : input;
	consoleObservableLogger.debug(`doFindGroup(input=${input},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService}): editor → ${editor}`);
	const options = input.options;

	// Group: Force modal if the editor has the RequiresModal capability,
	// but respect `workbench.editor.useModal: 'off'` as an explicit opt-out.
	if (isEditorInput(editor) && editor.hasCapability(EditorInputCapabilities.RequiresModal) && configurationService.getValue<UseModalEditorMode>(USE_MODAL_EDITOR_SETTING) !== 'off') {
		consoleObservableLogger.debug(`>>> Entering doFindGroup(input=${input},preferredGroup=${preferredGroup},editorGroupService=${editorGroupService},configurationService=${configurationService})`);
		group = editorGroupService.createModalEditorPart(options?.modal)
			.then(part => part.activeGroup);
	}

	// Group: Instance of Group
	else if (preferredGroup && typeof preferredGroup !== 'number') {
		group = preferredGroup;
	}

	// Group: Specific Group
	else if (typeof preferredGroup === 'number' && preferredGroup >= 0) {
		group = editorGroupService.getGroup(preferredGroup);
	}

	// Group: Side by Side
	else if (preferredGroup === SIDE_GROUP) {
		const direction = preferredSideBySideGroupDirection(configurationService);

		let candidateGroup = editorGroupService.findGroup({ direction });
		if (!candidateGroup || isGroupLockedForEditor(candidateGroup, editor)) {
			// Create new group either when the candidate group
			// is locked or was not found in the direction
			candidateGroup = editorGroupService.addGroup(editorGroupService.activeGroup, direction);
		}

		group = candidateGroup;
	}

	// Group: Aux Window
	else if (preferredGroup === AUX_WINDOW_GROUP) {
		group = editorGroupService.createAuxiliaryEditorPart(options?.auxiliary)
			.then(group => group.activeGroup);
	}

	// Group: Modal (gated behind a setting)
	else if (preferredGroup === MODAL_GROUP && configurationService.getValue<UseModalEditorMode>(USE_MODAL_EDITOR_SETTING) !== 'off') {
		group = editorGroupService.createModalEditorPart(options?.modal)
			.then(part => part.activeGroup);
	}

	// Group: Unspecified without a specific index to open
	else if (!options || typeof options.index !== 'number') {
		const groupsByLastActive = editorGroupService.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE);

		// Respect option to reveal an editor if it is already visible in any group
		if (options?.revealIfVisible) {
			for (const lastActiveGroup of groupsByLastActive) {
				if (isActive(lastActiveGroup, editor)) {
					group = lastActiveGroup;
					break;
				}
			}
		}

		// Respect option to reveal an editor if it is open (not necessarily visible)
		// Still prefer to reveal an editor in a group where the editor is active though.
		// We also try to reveal an editor if it has the `ForceReveal` or `Singleton`
		// capability which indicates that editor prefers to be revealed.
		if (!group) {
			if (options?.revealIfOpened || configurationService.getValue<boolean>('workbench.editor.revealIfOpen') || (isEditorInput(editor) && (editor.hasCapability(EditorInputCapabilities.ForceReveal) || editor.hasCapability(EditorInputCapabilities.Singleton)))) {
				let groupWithInputActive: IEditorGroup | undefined = undefined;
				let groupWithInputOpened: IEditorGroup | undefined = undefined;

				for (const group of groupsByLastActive) {
					if (isOpened(group, editor)) {
						if (!groupWithInputOpened) {
							groupWithInputOpened = group;
						}

						if (!groupWithInputActive && group.isActive(editor)) {
							groupWithInputActive = group;
						}
					}

					if (groupWithInputOpened && groupWithInputActive) {
						break; // we found all groups we wanted
					}
				}

				// Prefer a target group where the input is visible
				group = groupWithInputActive || groupWithInputOpened;
			}
		}
	}

	// Force modal editor part: redirect to the modal group when setting is 'on'
	if (!group && configurationService.getValue<UseModalEditorMode>(USE_MODAL_EDITOR_SETTING) === 'all') {
		group = editorGroupService.createModalEditorPart(options?.modal)
			.then(part => part.activeGroup);
	}

	// Fallback to active group if target not valid but avoid
	// locked editor groups unless editor is already opened there
	if (!group) {
		let candidateGroup = editorGroupService.activeGroup;

		// Locked group: find the next non-locked group
		// going up the neigbours of the group or create
		// a new group otherwise
		if (isGroupLockedForEditor(candidateGroup, editor)) {
			for (const group of editorGroupService.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE)) {
				if (isGroupLockedForEditor(group, editor)) {
					continue;
				}

				candidateGroup = group;
				break;
			}

			if (isGroupLockedForEditor(candidateGroup, editor)) {
				// Group is still locked, so we have to create a new
				// group to the side of the candidate group
				group = editorGroupService.addGroup(candidateGroup, preferredSideBySideGroupDirection(configurationService));
			} else {
				group = candidateGroup;
			}
		}

		// Non-locked group: take as is
		else {
			group = candidateGroup;
		}
	}

	return group;
}

function isGroupLockedForEditor(group: IEditorGroup, editor: EditorInput | IUntypedEditorInput): boolean {
	if (!group.isLocked) {
		consoleObservableLogger.debug(`>>> Entering isGroupLockedForEditor(group=${group},editor=${editor})`);
		// only relevant for locked editor groups
		consoleObservableLogger.debug(`<<< Exiting isGroupLockedForEditor(group=${group},editor=${editor})`);
		return false;
	}

	if (isOpened(group, editor)) {
		// special case: the locked group contains
		// the provided editor. in that case we do not want
		// to open the editor in any different group.
		return false;
	}

	// group is locked for this editor
	return true;
}

function isActive(group: IEditorGroup, editor: EditorInput | IUntypedEditorInput): boolean {
	if (!group.activeEditor) {
		consoleObservableLogger.debug(`>>> Entering isActive(group=${group},editor=${editor})`);
	consoleObservableLogger.debug(`<<< Exiting isActive(group=${group},editor=${editor})`);
		return false;
	}

	return group.activeEditor.matches(editor);
}

function isOpened(group: IEditorGroup, editor: EditorInput | IUntypedEditorInput): boolean {
	for (const typedEditor of group.editors) {
		consoleObservableLogger.debug(`>>> Entering isOpened(group=${group},editor=${editor})`);
		if (typedEditor.matches(editor)) {
			return true;
		consoleObservableLogger.debug(`<<< Exiting isOpened(group=${group},editor=${editor})`);
		}
	}

	return false;
}
