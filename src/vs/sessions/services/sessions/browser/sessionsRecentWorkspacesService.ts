consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename } from '../../../../base/common/resources.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { isRecentFolder, IWorkspacesService } from '../../../../platform/workspaces/common/workspaces.js';
import { ISessionWorkspace } from '../common/session.js';
import { ISessionsProvidersService } from './sessionsProvidersService.js';

const STORAGE_KEY_RECENT_WORKSPACES = 'sessions.recentlyPickedWorkspaces';
const MAX_RECENT_WORKSPACES = 10;
const MAX_VSCODE_RECENT_WORKSPACES = 10;

export function isWorktreeWorkspaceUri(uri: URI): boolean {
	return uri.path.split('/').some(segment => {
	consoleObservableLogger.debug(`>>> Entering isWorktreeWorkspaceUri(uri=${uri})`);
		const normalizedSegment = segment.toLowerCase();
		consoleObservableLogger.debug(`<<< Exiting isWorktreeWorkspaceUri(uri=${uri})`);
		return normalizedSegment.endsWith('.worktrees') || normalizedSegment === 'copilot-worktrees';
	});
}

/** A recently used folder, resolved to its workspace. `checked` marks the currently selected folder in the new-session workspace picker. */
export interface IRecentWorkspace {
	readonly workspace: ISessionWorkspace;
	readonly providerId: string;
	readonly checked: boolean;
}

interface IStoredRecentWorkspace {
	readonly uri: UriComponents;
	readonly providerId?: string;
	readonly checked: boolean;
}

export const ISessionsRecentWorkspacesService = createDecorator<ISessionsRecentWorkspacesService>('sessionsRecentWorkspacesService');

/** Single source of truth for the sessions' own "recently used" workspace folders, shared by every folder-selection surface. */
export interface ISessionsRecentWorkspacesService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeRecentWorkspaces: Event<void>;

	/**
	 * The recently used folders, resolved and most recent first: own history
	 * first, then (when `includeVSCodeRecents` is `true`, the default) VS
	 * Code's own recently opened folders (deduplicated against own history).
	 *
	 * Pass `false` to restrict to the sessions' own recently-picked history
	 * only. The new-session workspace picker checks this history before
	 * considering VS Code's recently opened folders.
	 */
	getRecentWorkspaces(includeVSCodeRecents?: boolean): IRecentWorkspace[];

	/** Records `folderUri` as most-recently used; `checked` un-checks every other entry. */
	addRecentWorkspace(folderUri: URI, providerId: string | undefined, checked: boolean): void;

	/** Removes `folderUri` from the recent list, wherever it came from (own history or VS Code's recents). */
	removeRecentWorkspace(folderUri: URI): void;

	/** Clears the `checked` flag on every recent entry. */
	clearCheckedWorkspace(): void;
}

/** Exported for direct instantiation in tests; consumers should depend on {@link ISessionsRecentWorkspacesService}. */
export class SessionsRecentWorkspacesService extends Disposable implements ISessionsRecentWorkspacesService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeRecentWorkspaces = this._register(new Emitter<void>());
	readonly onDidChangeRecentWorkspaces: Event<void> = this._onDidChangeRecentWorkspaces.event;

	private _vsCodeRecentFolderUris: URI[] = [];

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IWorkspacesService private readonly workspacesService: IWorkspacesService,
		@ISessionsProvidersService private readonly sessionsProvidersService: ISessionsProvidersService,
	) {
		super();

		this._refreshVSCodeRecentWorkspaces();
		this._register(this.workspacesService.onDidChangeRecentlyOpened(() => this._refreshVSCodeRecentWorkspaces()));
	}

	getRecentWorkspaces(includeVSCodeRecents = true): IRecentWorkspace[] {
		const own = this._getStoredRecentWorkspaces();
		consoleObservableLogger.debug(`getRecentWorkspaces(includeVSCodeRecents=${includeVSCodeRecents}): own → ${own}`);
		if (!includeVSCodeRecents) {
			consoleObservableLogger.debug(`>>> Entering getRecentWorkspaces(includeVSCodeRecents=${includeVSCodeRecents})`);
			consoleObservableLogger.debug(`<<< Exiting getRecentWorkspaces(includeVSCodeRecents=${includeVSCodeRecents})`);
			return this._resolveStored(own);
		}

		const ownUris = new Set(own.map(o => this.uriIdentityService.extUri.getComparisonKey(URI.revive(o.uri))));
		consoleObservableLogger.debug(`getRecentWorkspaces(includeVSCodeRecents=${includeVSCodeRecents}): ownUris → ${ownUris}`);
		const vsCode = this._vsCodeRecentFolderUris
			.filter(uri => !ownUris.has(this.uriIdentityService.extUri.getComparisonKey(uri)))
			.map(uri => ({ uri: uri.toJSON(), providerId: undefined, checked: false }) satisfies IStoredRecentWorkspace);

		return this._resolveStored([...own, ...vsCode]);
	}

	private _resolveStored(stored: readonly IStoredRecentWorkspace[]): IRecentWorkspace[] {
		const recents: IRecentWorkspace[] = [];
		for (const entry of stored) {
			consoleObservableLogger.debug(`>>> Entering _resolveStored(stored=${stored})`);
			const folderUri = URI.revive(entry.uri);
			const resolved = this._resolveWorkspace(folderUri, entry.providerId);
			consoleObservableLogger.debug(`_resolveStored(stored=${stored}): folderUri → ${folderUri}`);
			if (resolved) {
				recents.push({ workspace: resolved.workspace, providerId: resolved.providerId, checked: entry.checked });
			}
		}
		return recents;
	}

	addRecentWorkspace(folderUri: URI, providerId: string | undefined, checked: boolean): void {
		const recents = this._getStoredRecentWorkspaces();
		consoleObservableLogger.debug(`>>> Entering addRecentWorkspace(folderUri=${folderUri},providerId=${providerId},checked=${checked})`);
		const filtered = recents.map(p => {
			// Remove the entry being re-added (it will go to the front)
			if (this.uriIdentityService.extUri.isEqual(URI.revive(p.uri), folderUri)) {
				return undefined;
			}
			// Clear checked from all other entries when marking checked
			if (checked && p.checked) {
				return { ...p, checked: false };
			}
			return p;
		}).filter((p): p is IStoredRecentWorkspace => p !== undefined);

		const entry: IStoredRecentWorkspace = { uri: folderUri.toJSON(), providerId, checked };
		const updated = [entry, ...filtered].slice(0, MAX_RECENT_WORKSPACES);
		this._persistRecentWorkspaces(updated);
		consoleObservableLogger.debug(`addRecentWorkspace(folderUri=${folderUri},providerId=${providerId},checked=${checked}): updated → ${updated}`);
	}

	removeRecentWorkspace(folderUri: URI): void {
		const recents = this._getStoredRecentWorkspaces();
		consoleObservableLogger.debug(`removeRecentWorkspace(folderUri=${folderUri}): recents → ${recents}`);
		const updated = recents.filter(p => !this.uriIdentityService.extUri.isEqual(URI.revive(p.uri), folderUri));
		if (updated.length !== recents.length) {
			consoleObservableLogger.debug(`>>> Entering removeRecentWorkspace(folderUri=${folderUri})`);
			this._persistRecentWorkspaces(updated);
		}
		this.workspacesService.removeRecentlyOpened([folderUri]);
	}

	clearCheckedWorkspace(): void {
		consoleObservableLogger.debug('>>> Entering clearCheckedWorkspace()');
		const recents = this._getStoredRecentWorkspaces();
		consoleObservableLogger.debug(`clearCheckedWorkspace(): recents → ${recents}`);
		const updated = recents.map(p => ({ ...p, checked: false }));
		consoleObservableLogger.debug(`clearCheckedWorkspace(): updated → ${updated}`);
		this._persistRecentWorkspaces(updated);
		consoleObservableLogger.debug('<<< Exiting clearCheckedWorkspace()');
	}

	/** Resolves `folderUri` to its workspace, trying `preferredProviderId` first if given. */
	private _resolveWorkspace(folderUri: URI, preferredProviderId?: string): { providerId: string; workspace: ISessionWorkspace } | undefined {
		if (preferredProviderId) {
			consoleObservableLogger.debug(`>>> Entering _resolveWorkspace(folderUri=${folderUri},preferredProviderId=${preferredProviderId})`);
			const preferred = this.sessionsProvidersService.getProvider(preferredProviderId);
			const workspace = preferred?.resolveWorkspace(folderUri);
			consoleObservableLogger.debug(`_resolveWorkspace(folderUri=${folderUri},preferredProviderId=${preferredProviderId}): preferred → ${preferred}`);
			if (workspace) {
				return { providerId: preferredProviderId, workspace };
			}
		}
		for (const provider of this.sessionsProvidersService.getProviders()) {
			const workspace = provider.resolveWorkspace(folderUri);
			if (workspace) {
				return { providerId: provider.id, workspace };
			}
		}
		return undefined;
	}

	private async _refreshVSCodeRecentWorkspaces(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering _refreshVSCodeRecentWorkspaces()');
		const recentlyOpened = await this.workspacesService.getRecentlyOpened();
		consoleObservableLogger.debug(`_refreshVSCodeRecentWorkspaces(): recentlyOpened → ${recentlyOpened}`);
		this._vsCodeRecentFolderUris = recentlyOpened.workspaces
			.filter(isRecentFolder)
			.map(f => f.folderUri)
			.filter(uri => !basename(uri).startsWith('copilot-'))
			.filter(uri => !isWorktreeWorkspaceUri(uri))
			.slice(0, MAX_VSCODE_RECENT_WORKSPACES);
		this._onDidChangeRecentWorkspaces.fire();
		consoleObservableLogger.debug(`_refreshVSCodeRecentWorkspaces(): this._vsCodeRecentFolderUris → ${this._vsCodeRecentFolderUris}`);
	}

	private _getStoredRecentWorkspaces(): IStoredRecentWorkspace[] {
		const raw = this.storageService.get(STORAGE_KEY_RECENT_WORKSPACES, StorageScope.PROFILE);
		consoleObservableLogger.debug(`_getStoredRecentWorkspaces(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _getStoredRecentWorkspaces()'); const _start = Date.now();
		if (!raw) {
			return [];
		}
		try {
			return JSON.parse(raw) as IStoredRecentWorkspace[];
		} catch {
			consoleObservableLogger.info(`_getStoredRecentWorkspaces(): API call took ${Date.now() - _start} ms`);
			consoleObservableLogger.debug('<<< Exiting _getStoredRecentWorkspaces()');
			return [];
		}
	}

	private _persistRecentWorkspaces(entries: IStoredRecentWorkspace[]): void {
		consoleObservableLogger.debug(`>>> Entering _persistRecentWorkspaces(entries=${entries})`);
		this.storageService.store(STORAGE_KEY_RECENT_WORKSPACES, JSON.stringify(entries), StorageScope.PROFILE, StorageTarget.MACHINE);
		this._onDidChangeRecentWorkspaces.fire();
		consoleObservableLogger.debug(`<<< Exiting _persistRecentWorkspaces(entries=${entries})`);
	}
}

registerSingleton(ISessionsRecentWorkspacesService, SessionsRecentWorkspacesService, InstantiationType.Delayed);
