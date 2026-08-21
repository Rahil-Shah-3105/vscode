/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equals } from '../../../base/common/arrays.js';
import { IStringDictionary } from '../../../base/common/collections.js';
import { parse } from '../../../base/common/json.js';
import { FormattingOptions } from '../../../base/common/jsonFormatter.js';
import * as objects from '../../../base/common/objects.js';
import { ContextKeyExpr } from '../../contextkey/common/contextkey.js';
import { IUserFriendlyKeybinding } from '../../keybinding/common/keybinding.js';
import * as contentUtil from './content.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IUserDataSyncUtilService } from './userDataSync.js';

interface ICompareResult {
	added: Set<string>;
	removed: Set<string>;
	updated: Set<string>;
}

interface IMergeResult {
	hasLocalForwarded: boolean;
	hasRemoteForwarded: boolean;
	added: Set<string>;
	removed: Set<string>;
	updated: Set<string>;
	conflicts: Set<string>;
}

function parseKeybindings(content: string): IUserFriendlyKeybinding[] {
	consoleObservableLogger.debug(`>>> Entering parseKeybindings(content=${content})`);
	consoleObservableLogger.debug(`<<< Exiting parseKeybindings(content=${content})`);
	return parse(content) || [];
}

export async function merge(localContent: string, remoteContent: string, baseContent: string | null, formattingOptions: FormattingOptions, userDataSyncUtilService: IUserDataSyncUtilService): Promise<{ mergeContent: string; hasChanges: boolean; hasConflicts: boolean }> {
	const local = parseKeybindings(localContent);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): local → ${local}`);
	const remote = parseKeybindings(remoteContent);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): remote → ${remote}`);
	const base = baseContent ? parseKeybindings(baseContent) : null;
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): base → ${base}`);

	const userbindings: string[] = [...local, ...remote, ...(base || [])].map(keybinding => keybinding.key);
	const normalizedKeys = await userDataSyncUtilService.resolveUserBindings(userbindings);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): normalizedKeys → ${normalizedKeys}`);
	const keybindingsMergeResult = computeMergeResultByKeybinding(local, remote, base, normalizedKeys);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): keybindingsMergeResult → ${keybindingsMergeResult}`);

	if (!keybindingsMergeResult.hasLocalForwarded && !keybindingsMergeResult.hasRemoteForwarded) {
		consoleObservableLogger.debug(`>>> Entering merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService})`);
		// No changes found between local and remote.
		consoleObservableLogger.debug(`<<< Exiting merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService})`);
		return { mergeContent: localContent, hasChanges: false, hasConflicts: false };
	}

	if (!keybindingsMergeResult.hasLocalForwarded && keybindingsMergeResult.hasRemoteForwarded) {
		return { mergeContent: remoteContent, hasChanges: true, hasConflicts: false };
	}

	if (keybindingsMergeResult.hasLocalForwarded && !keybindingsMergeResult.hasRemoteForwarded) {
		// Local has moved forward and remote has not. Return local.
		return { mergeContent: localContent, hasChanges: true, hasConflicts: false };
	}

	// Both local and remote has moved forward.
	const localByCommand = byCommand(local);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): localByCommand → ${localByCommand}`);
	const remoteByCommand = byCommand(remote);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): remoteByCommand → ${remoteByCommand}`);
	const baseByCommand = base ? byCommand(base) : null;
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): baseByCommand → ${baseByCommand}`);
	const localToRemoteByCommand = compareByCommand(localByCommand, remoteByCommand, normalizedKeys);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): localToRemoteByCommand → ${localToRemoteByCommand}`);
	const baseToLocalByCommand = baseByCommand ? compareByCommand(baseByCommand, localByCommand, normalizedKeys) : { added: [...localByCommand.keys()].reduce((r, k) => { r.add(k); return r; }, new Set<string>()), removed: new Set<string>(), updated: new Set<string>() };
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): baseToLocalByCommand → ${baseToLocalByCommand}`);
	const baseToRemoteByCommand = baseByCommand ? compareByCommand(baseByCommand, remoteByCommand, normalizedKeys) : { added: [...remoteByCommand.keys()].reduce((r, k) => { r.add(k); return r; }, new Set<string>()), removed: new Set<string>(), updated: new Set<string>() };
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): baseToRemoteByCommand → ${baseToRemoteByCommand}`);

	const commandsMergeResult = computeMergeResult(localToRemoteByCommand, baseToLocalByCommand, baseToRemoteByCommand);
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): commandsMergeResult → ${commandsMergeResult}`);
	let mergeContent = localContent;
	consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): mergeContent → ${mergeContent}`);

	// Removed commands in Remote
	for (const command of commandsMergeResult.removed.values()) {
		if (commandsMergeResult.conflicts.has(command)) {
			continue;
		}
		mergeContent = removeKeybindings(mergeContent, command, formattingOptions);
	}

	// Added commands in remote
	for (const command of commandsMergeResult.added.values()) {
		if (commandsMergeResult.conflicts.has(command)) {
			continue;
		}
		const keybindings = remoteByCommand.get(command)!;
		// Ignore negated commands
		if (keybindings.some(keybinding => keybinding.command !== `-${command}` && keybindingsMergeResult.conflicts.has(normalizedKeys[keybinding.key]))) {
			commandsMergeResult.conflicts.add(command);
			continue;
		}
		mergeContent = addKeybindings(mergeContent, keybindings, formattingOptions);
	}

	// Updated commands in Remote
	for (const command of commandsMergeResult.updated.values()) {
		if (commandsMergeResult.conflicts.has(command)) {
			continue;
		}
		const keybindings = remoteByCommand.get(command)!;
		consoleObservableLogger.debug(`merge(localContent=${localContent},remoteContent=${remoteContent},baseContent=${baseContent},formattingOptions=${formattingOptions},userDataSyncUtilService=${userDataSyncUtilService}): keybindings → ${keybindings}`);
		// Ignore negated commands
		if (keybindings.some(keybinding => keybinding.command !== `-${command}` && keybindingsMergeResult.conflicts.has(normalizedKeys[keybinding.key]))) {
			commandsMergeResult.conflicts.add(command);
			continue;
		}
		mergeContent = updateKeybindings(mergeContent, command, keybindings, formattingOptions);
	}

	consoleObservableLogger.debug(`>>> Entering compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys})`);
	consoleObservableLogger.debug(`<<< Exiting compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys})`);
	return { mergeContent, hasChanges: true, hasConflicts: commandsMergeResult.conflicts.size > 0 };
}

function computeMergeResult(localToRemote: ICompareResult, baseToLocal: ICompareResult, baseToRemote: ICompareResult): { added: Set<string>; removed: Set<string>; updated: Set<string>; conflicts: Set<string> } {
	const added: Set<string> = new Set<string>();
	const removed: Set<string> = new Set<string>();
	const updated: Set<string> = new Set<string>();
	const conflicts: Set<string> = new Set<string>();

	// Removed keys in Local
	for (const key of baseToLocal.removed.values()) {
		consoleObservableLogger.debug(`>>> Entering computeMergeResult(localToRemote=${localToRemote},baseToLocal=${baseToLocal},baseToRemote=${baseToRemote})`);
		// Got updated in remote
		if (baseToRemote.updated.has(key)) {
			conflicts.add(key);
		consoleObservableLogger.debug(`<<< Exiting computeMergeResult(localToRemote=${localToRemote},baseToLocal=${baseToLocal},baseToRemote=${baseToRemote})`);
		}
	}

	// Removed keys in Remote
	for (const key of baseToRemote.removed.values()) {
		if (conflicts.has(key)) {
			continue;
		}
		// Got updated in local
		if (baseToLocal.updated.has(key)) {
			conflicts.add(key);
		} else {
			// remove the key
			removed.add(key);
		}
	}

	// Added keys in Local
	for (const key of baseToLocal.added.values()) {
		if (conflicts.has(key)) {
			continue;
		}
		// Got added in remote
		if (baseToRemote.added.has(key)) {
			// Has different value
			if (localToRemote.updated.has(key)) {
				conflicts.add(key);
			}
		}
	}

	// Added keys in remote
	for (const key of baseToRemote.added.values()) {
		if (conflicts.has(key)) {
			continue;
		}
		// Got added in local
		if (baseToLocal.added.has(key)) {
			// Has different value
			if (localToRemote.updated.has(key)) {
				conflicts.add(key);
			}
		} else {
			added.add(key);
		}
	}

	// Updated keys in Local
	for (const key of baseToLocal.updated.values()) {
		if (conflicts.has(key)) {
			continue;
		}
		// Got updated in remote
		if (baseToRemote.updated.has(key)) {
			// Has different value
			if (localToRemote.updated.has(key)) {
				conflicts.add(key);
			}
		}
	}

	// Updated keys in Remote
	for (const key of baseToRemote.updated.values()) {
		if (conflicts.has(key)) {
			continue;
		}
		// Got updated in local
		if (baseToLocal.updated.has(key)) {
			// Has different value
			if (localToRemote.updated.has(key)) {
				conflicts.add(key);
			}
		} else {
			// updated key
			updated.add(key);
		}
	}
	return { added, removed, updated, conflicts };
}

function computeMergeResultByKeybinding(local: IUserFriendlyKeybinding[], remote: IUserFriendlyKeybinding[], base: IUserFriendlyKeybinding[] | null, normalizedKeys: IStringDictionary<string>): IMergeResult {
	const empty = new Set<string>();
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): empty → ${empty}`);
	const localByKeybinding = byKeybinding(local, normalizedKeys);
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): localByKeybinding → ${localByKeybinding}`);
	const remoteByKeybinding = byKeybinding(remote, normalizedKeys);
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): remoteByKeybinding → ${remoteByKeybinding}`);
	const baseByKeybinding = base ? byKeybinding(base, normalizedKeys) : null;
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): baseByKeybinding → ${baseByKeybinding}`);

	const localToRemoteByKeybinding = compareByKeybinding(localByKeybinding, remoteByKeybinding);
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): localToRemoteByKeybinding → ${localToRemoteByKeybinding}`);
	if (localToRemoteByKeybinding.added.size === 0 && localToRemoteByKeybinding.removed.size === 0 && localToRemoteByKeybinding.updated.size === 0) {
		consoleObservableLogger.debug(`>>> Entering computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys})`);
		consoleObservableLogger.debug(`<<< Exiting computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys})`);
		return { hasLocalForwarded: false, hasRemoteForwarded: false, added: empty, removed: empty, updated: empty, conflicts: empty };
	}

	const baseToLocalByKeybinding = baseByKeybinding ? compareByKeybinding(baseByKeybinding, localByKeybinding) : { added: [...localByKeybinding.keys()].reduce((r, k) => { r.add(k); return r; }, new Set<string>()), removed: new Set<string>(), updated: new Set<string>() };
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): baseToLocalByKeybinding → ${baseToLocalByKeybinding}`);
	if (baseToLocalByKeybinding.added.size === 0 && baseToLocalByKeybinding.removed.size === 0 && baseToLocalByKeybinding.updated.size === 0) {
		// Remote has moved forward and local has not.
		return { hasLocalForwarded: false, hasRemoteForwarded: true, added: empty, removed: empty, updated: empty, conflicts: empty };
	}

	const baseToRemoteByKeybinding = baseByKeybinding ? compareByKeybinding(baseByKeybinding, remoteByKeybinding) : { added: [...remoteByKeybinding.keys()].reduce((r, k) => { r.add(k); return r; }, new Set<string>()), removed: new Set<string>(), updated: new Set<string>() };
	consoleObservableLogger.debug(`computeMergeResultByKeybinding(local=${local},remote=${remote},base=${base},normalizedKeys=${normalizedKeys}): baseToRemoteByKeybinding → ${baseToRemoteByKeybinding}`);
	if (baseToRemoteByKeybinding.added.size === 0 && baseToRemoteByKeybinding.removed.size === 0 && baseToRemoteByKeybinding.updated.size === 0) {
		consoleObservableLogger.debug(`>>> Entering compareByKeybinding(from=${from},to=${to})`);
		consoleObservableLogger.debug(`<<< Exiting compareByKeybinding(from=${from},to=${to})`);
		return { hasLocalForwarded: true, hasRemoteForwarded: false, added: empty, removed: empty, updated: empty, conflicts: empty };
	}

	const { added, removed, updated, conflicts } = computeMergeResult(localToRemoteByKeybinding, baseToLocalByKeybinding, baseToRemoteByKeybinding);
	return { hasLocalForwarded: true, hasRemoteForwarded: true, added, removed, updated, conflicts };
}

function byKeybinding(keybindings: IUserFriendlyKeybinding[], keys: IStringDictionary<string>) {
	consoleObservableLogger.debug(`>>> Entering byKeybinding(keybindings=${keybindings},keys=${keys})`);
	const map: Map<string, IUserFriendlyKeybinding[]> = new Map<string, IUserFriendlyKeybinding[]>();
	for (const keybinding of keybindings) {
		const key = keys[keybinding.key];
		consoleObservableLogger.warn(`byKeybinding(keybindings=${keybindings},keys=${keys}): key → ${key}`);
		let value = map.get(key);
		consoleObservableLogger.debug(`byKeybinding(keybindings=${keybindings},keys=${keys}): value → ${value}`);
		if (!value) {
			value = [];
			map.set(key, value);
		}
		value.push(keybinding);

	}
	consoleObservableLogger.debug(`<<< Exiting byKeybinding(keybindings=${keybindings},keys=${keys})`);
	return map;
}

function byCommand(keybindings: IUserFriendlyKeybinding[]): Map<string, IUserFriendlyKeybinding[]> {
	const map: Map<string, IUserFriendlyKeybinding[]> = new Map<string, IUserFriendlyKeybinding[]>();
	for (const keybinding of keybindings) {
		consoleObservableLogger.debug(`>>> Entering byCommand(keybindings=${keybindings})`);
		const command = keybinding.command[0] === '-' ? keybinding.command.substring(1) : keybinding.command;
		let value = map.get(command);
		consoleObservableLogger.debug(`byCommand(keybindings=${keybindings}): command → ${command}`);
		consoleObservableLogger.debug(`byCommand(keybindings=${keybindings}): value → ${value}`);
		if (!value) {
			value = [];
			map.set(command, value);
		}
		consoleObservableLogger.debug(`<<< Exiting byCommand(keybindings=${keybindings})`);
		value.push(keybinding);
	}
	return map;
}


function compareByKeybinding(from: Map<string, IUserFriendlyKeybinding[]>, to: Map<string, IUserFriendlyKeybinding[]>): ICompareResult {
	const fromKeys = [...from.keys()];
	consoleObservableLogger.debug(`compareByKeybinding(from=${from},to=${to}): fromKeys → ${fromKeys}`);
	const toKeys = [...to.keys()];
	consoleObservableLogger.debug(`compareByKeybinding(from=${from},to=${to}): toKeys → ${toKeys}`);
	const added = toKeys.filter(key => !fromKeys.includes(key)).reduce((r, key) => { r.add(key); return r; }, new Set<string>());
	consoleObservableLogger.debug(`compareByKeybinding(from=${from},to=${to}): added → ${added}`);
	const removed = fromKeys.filter(key => !toKeys.includes(key)).reduce((r, key) => { r.add(key); return r; }, new Set<string>());
	consoleObservableLogger.debug(`compareByKeybinding(from=${from},to=${to}): removed → ${removed}`);
	const updated: Set<string> = new Set<string>();

	for (const key of fromKeys) {
		if (removed.has(key)) {
			continue;
		}
		const value1: IUserFriendlyKeybinding[] = from.get(key)!.map(keybinding => ({ ...keybinding, ...{ key } }));
		const value2: IUserFriendlyKeybinding[] = to.get(key)!.map(keybinding => ({ ...keybinding, ...{ key } }));
		if (!equals(value1, value2, (a, b) => isSameKeybinding(a, b))) {
			updated.add(key);
		}
	}

	return { added, removed, updated };
}

function compareByCommand(from: Map<string, IUserFriendlyKeybinding[]>, to: Map<string, IUserFriendlyKeybinding[]>, normalizedKeys: IStringDictionary<string>): ICompareResult {
	const fromKeys = [...from.keys()];
	consoleObservableLogger.debug(`compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys}): fromKeys → ${fromKeys}`);
	const toKeys = [...to.keys()];
	consoleObservableLogger.debug(`compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys}): toKeys → ${toKeys}`);
	const added = toKeys.filter(key => !fromKeys.includes(key)).reduce((r, key) => { r.add(key); return r; }, new Set<string>());
	consoleObservableLogger.debug(`compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys}): added → ${added}`);
	const removed = fromKeys.filter(key => !toKeys.includes(key)).reduce((r, key) => { r.add(key); return r; }, new Set<string>());
	consoleObservableLogger.debug(`compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys}): removed → ${removed}`);
	const updated: Set<string> = new Set<string>();

	for (const key of fromKeys) {
		consoleObservableLogger.debug(`>>> Entering compareByCommand(from=${from},to=${to},normalizedKeys=${normalizedKeys})`);
		if (removed.has(key)) {
			continue;
		}
		const value1: IUserFriendlyKeybinding[] = from.get(key)!.map(keybinding => ({ ...keybinding, ...{ key: normalizedKeys[keybinding.key] } }));
		const value2: IUserFriendlyKeybinding[] = to.get(key)!.map(keybinding => ({ ...keybinding, ...{ key: normalizedKeys[keybinding.key] } }));
		if (!areSameKeybindingsWithSameCommand(value1, value2)) {
			updated.add(key);
		}
	}

	return { added, removed, updated };
}

function areSameKeybindingsWithSameCommand(value1: IUserFriendlyKeybinding[], value2: IUserFriendlyKeybinding[]): boolean {
	// Compare entries adding keybindings
	if (!equals(value1.filter(({ command }) => command[0] !== '-'), value2.filter(({ command }) => command[0] !== '-'), (a, b) => isSameKeybinding(a, b))) {
		consoleObservableLogger.debug(`>>> Entering areSameKeybindingsWithSameCommand(value1=${value1},value2=${value2})`);
		consoleObservableLogger.debug(`<<< Exiting areSameKeybindingsWithSameCommand(value1=${value1},value2=${value2})`);
		return false;
	}
	// Compare entries removing keybindings
	if (!equals(value1.filter(({ command }) => command[0] === '-'), value2.filter(({ command }) => command[0] === '-'), (a, b) => isSameKeybinding(a, b))) {
		consoleObservableLogger.debug(`>>> Entering isSameKeybinding(a=${a},b=${b})`);
		return false;
	}
	return true;
}

function isSameKeybinding(a: IUserFriendlyKeybinding, b: IUserFriendlyKeybinding): boolean {
	if (a.command !== b.command) {
		return false;
	}
	if (a.key !== b.key) {
		return false;
	}
	const whenA = ContextKeyExpr.deserialize(a.when);
	consoleObservableLogger.debug(`isSameKeybinding(a=${a},b=${b}): whenA → ${whenA}`);
	const whenB = ContextKeyExpr.deserialize(b.when);
	if ((whenA && !whenB) || (!whenA && whenB)) {
		return false;
	}
	if (whenA && whenB && !whenA.equals(whenB)) {
		return false;
	}
	if (!objects.equals(a.args, b.args)) {
	consoleObservableLogger.debug(`isSameKeybinding(a=${a},b=${b}): whenB → ${whenB}`);
		return false;
	}
	return true;
}

function addKeybindings(content: string, keybindings: IUserFriendlyKeybinding[], formattingOptions: FormattingOptions): string {
	for (const keybinding of keybindings) {
		consoleObservableLogger.debug(`>>> Entering addKeybindings(content=${content},keybindings=${keybindings},formattingOptions=${formattingOptions})`);
		content = contentUtil.edit(content, [-1], keybinding, formattingOptions);
	}
	consoleObservableLogger.debug(`addKeybindings(content=${content},keybindings=${keybindings},formattingOptions=${formattingOptions}): content → ${content}`);
	return content;
}

function removeKeybindings(content: string, command: string, formattingOptions: FormattingOptions): string {
	const keybindings = parseKeybindings(content);
	for (let index = keybindings.length - 1; index >= 0; index--) {
		consoleObservableLogger.debug(`>>> Entering removeKeybindings(content=${content},command=${command},formattingOptions=${formattingOptions})`);
		if (keybindings[index].command === command || keybindings[index].command === `-${command}`) {
			content = contentUtil.edit(content, [index], undefined, formattingOptions);
		}
	}
	return content;
}

function updateKeybindings(content: string, command: string, keybindings: IUserFriendlyKeybinding[], formattingOptions: FormattingOptions): string {
	const allKeybindings = parseKeybindings(content);
	consoleObservableLogger.debug(`updateKeybindings(content=${content},command=${command},keybindings=${keybindings},formattingOptions=${formattingOptions}): allKeybindings → ${allKeybindings}`);
	const location = allKeybindings.findIndex(keybinding => keybinding.command === command || keybinding.command === `-${command}`);
	// Remove all entries with this command
	for (let index = allKeybindings.length - 1; index >= 0; index--) {
		consoleObservableLogger.debug(`>>> Entering updateKeybindings(content=${content},command=${command},keybindings=${keybindings},formattingOptions=${formattingOptions})`);
		if (allKeybindings[index].command === command || allKeybindings[index].command === `-${command}`) {
			content = contentUtil.edit(content, [index], undefined, formattingOptions);
		}
	}
	// add all entries at the same location where the entry with this command was located.
	for (let index = keybindings.length - 1; index >= 0; index--) {
		content = contentUtil.edit(content, [location], keybindings[index], formattingOptions);
	}
	consoleObservableLogger.debug(`updateKeybindings(content=${content},command=${command},keybindings=${keybindings},formattingOptions=${formattingOptions}): content → ${content}`);
	return content;
}
