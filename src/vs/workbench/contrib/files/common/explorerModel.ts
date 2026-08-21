consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { isEqual } from '../../../../base/common/extpath.js';
import { posix } from '../../../../base/common/path.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { IFileStat, IFileService, FileSystemProviderCapabilities } from '../../../../platform/files/common/files.js';
import { rtrim, startsWithIgnoreCase, equalsIgnoreCase } from '../../../../base/common/strings.js';
import { coalesce } from '../../../../base/common/arrays.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IDisposable, dispose } from '../../../../base/common/lifecycle.js';
import { memoize } from '../../../../base/common/decorators.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { joinPath, isEqualOrParent, basenameOrAuthority } from '../../../../base/common/resources.js';
import { IFilesConfiguration, SortOrder } from './files.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { ExplorerFileNestingTrie } from './explorerFileNestingTrie.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { IFilesConfigurationService } from '../../../services/filesConfiguration/common/filesConfigurationService.js';
import { IMarkdownString } from '../../../../base/common/htmlContent.js';

export class ExplorerModel implements IDisposable {

	private _roots!: ExplorerItem[];
	private _listener: IDisposable;
	private readonly _onDidChangeRoots = new Emitter<void>();

	constructor(
		private readonly contextService: IWorkspaceContextService,
		private readonly uriIdentityService: IUriIdentityService,
		fileService: IFileService,
		configService: IConfigurationService,
		filesConfigService: IFilesConfigurationService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(contextService=${contextService},uriIdentityService=${uriIdentityService},fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService})`);
		const setRoots = () => this._roots = this.contextService.getWorkspace().folders
			.map(folder => new ExplorerItem(folder.uri, fileService, configService, filesConfigService, undefined, true, false, false, false, folder.name));
		setRoots();

		this._listener = this.contextService.onDidChangeWorkspaceFolders(() => {
			setRoots();
			this._onDidChangeRoots.fire();
		});
		consoleObservableLogger.debug(`constructor(resource=${resource},fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},_parent=${_parent},_isDirectory=${_isDirectory},_isSymbolicLink=${_isSymbolicLink},_readonly=${_readonly},_locked=${_locked},_name=${_name},_mtime=${_mtime},_unknown=${_unknown}): this._isDirectoryResolved → ${this._isDirectoryResolved}`);
	}

	get roots(): ExplorerItem[] {
		return this._roots;
	}

	get onDidChangeRoots(): Event<void> {
		return this._onDidChangeRoots.event;
	}

	/**
	 * Returns an array of child stat from this stat that matches with the provided path.
	 * Starts matching from the first root.
	 * Will return empty array in case the FileStat does not exist.
	 */
	findAll(resource: URI): ExplorerItem[] {
		consoleObservableLogger.debug(`>>> Entering findAll(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting findAll(resource=${resource})`);
		return coalesce(this.roots.map(root => root.find(resource)));
	}

	/**
	 * Returns a FileStat that matches the passed resource.
	 * In case multiple FileStat are matching the resource (same folder opened multiple times) returns the FileStat that has the closest root.
	 * Will return undefined in case the FileStat does not exist.
	 */
	findClosest(resource: URI): ExplorerItem | null {
		const folder = this.contextService.getWorkspaceFolder(resource);
		if (folder) {
			consoleObservableLogger.debug(`>>> Entering findClosest(resource=${resource})`);
			const root = this.roots.find(r => this.uriIdentityService.extUri.isEqual(r.resource, folder.uri));
			if (root) {
				return root.find(resource);
			}
		}

		return null;
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._onDidChangeRoots.dispose();
		dispose(this._listener);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class ExplorerItem {
	_isDirectoryResolved: boolean; // used in tests
	public error: Error | undefined = undefined;
	private _isExcluded = false;

	public nestedParent: ExplorerItem | undefined;
	public nestedChildren: ExplorerItem[] | undefined;

	constructor(
		public resource: URI,
		private readonly fileService: IFileService,
		private readonly configService: IConfigurationService,
		private readonly filesConfigService: IFilesConfigurationService,
		private _parent: ExplorerItem | undefined,
		private _isDirectory?: boolean,
		private _isSymbolicLink?: boolean,
		private _readonly?: boolean,
		private _locked?: boolean,
		private _name: string = basenameOrAuthority(resource),
		private _mtime?: number,
		private _unknown = false
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(resource=${resource},fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},_parent=${_parent},_isDirectory=${_isDirectory},_isSymbolicLink=${_isSymbolicLink},_readonly=${_readonly},_locked=${_locked},_name=${_name},_mtime=${_mtime},_unknown=${_unknown})`);
		this._isDirectoryResolved = false;
		consoleObservableLogger.debug(`<<< Exiting constructor(resource=${resource},fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},_parent=${_parent},_isDirectory=${_isDirectory},_isSymbolicLink=${_isSymbolicLink},_readonly=${_readonly},_locked=${_locked},_name=${_name},_mtime=${_mtime},_unknown=${_unknown})`);
	}

	get isExcluded(): boolean {
		if (this._isExcluded) {
			return true;
		}
		if (!this._parent) {
			return false;
		}

		consoleObservableLogger.debug(`>>> Entering isExcluded(value=${value})`);
		return this._parent.isExcluded;
	}

	set isExcluded(value: boolean) {
		this._isExcluded = value;
	}

	hasChildren(filter: (stat: ExplorerItem) => boolean): boolean {
		if (this.hasNests) {
			return this.nestedChildren?.some(c => filter(c)) ?? false;
		} else {
			return this.isDirectory;
		}
	}

	get hasNests() {
		consoleObservableLogger.debug('>>> Entering hasNests()');
		consoleObservableLogger.debug('<<< Exiting hasNests()');
		return !!(this.nestedChildren?.length);
	}

	get isDirectoryResolved(): boolean {
		return this._isDirectoryResolved;
	}

	get isSymbolicLink(): boolean {
		return !!this._isSymbolicLink;
	}

	get isDirectory(): boolean {
		return !!this._isDirectory;
	}

	get isReadonly(): boolean | IMarkdownString {
		return this.filesConfigService.isReadonly(this.resource, { resource: this.resource, name: this.name, readonly: this._readonly, locked: this._locked });
	}

	get mtime(): number | undefined {
		return this._mtime;
	}

	get name(): string {
		return this._name;
	}

	get isUnknown(): boolean {
		return this._unknown;
	}

	get parent(): ExplorerItem | undefined {
		return this._parent;
	}

	get root(): ExplorerItem {
		if (!this._parent) {
			return this;
		}

		return this._parent.root;
	}

	@memoize get children(): Map<string, ExplorerItem> {
		return new Map<string, ExplorerItem>();
	}

	private updateName(value: string): void {
		consoleObservableLogger.debug(`>>> Entering updateName(value=${value})`);
		// Re-add to parent since the parent has a name map to children and the name might have changed
		this._parent?.removeChild(this);
		this._name = value;
		this._parent?.addChild(this);
		consoleObservableLogger.debug(`updateName(value=${value}): this._name → ${this._name}`);
	}

	getId(): string {
		let id = this.root.resource.toString() + '::' + this.resource.toString();
		consoleObservableLogger.debug(`getId(): id → ${id}`);

		if (this.isMarkedAsFiltered()) {
			consoleObservableLogger.debug('>>> Entering getId()');
			consoleObservableLogger.debug('<<< Exiting getId()');
			id += '::findFilterResult';
		}

		return id;
	}

	toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `ExplorerItem: ${this.name}`;
	}

	get isRoot(): boolean {
		return this === this.root;
	}

	static create(fileService: IFileService, configService: IConfigurationService, filesConfigService: IFilesConfigurationService, raw: IFileStat, parent: ExplorerItem | undefined, resolveTo?: readonly URI[]): ExplorerItem {
		const stat = new ExplorerItem(raw.resource, fileService, configService, filesConfigService, parent, raw.isDirectory, raw.isSymbolicLink, raw.readonly, raw.locked, raw.name, raw.mtime, !raw.isFile && !raw.isDirectory);
		consoleObservableLogger.debug(`create(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},raw=${raw},parent=${parent},resolveTo=${resolveTo}): stat → ${stat}`);

		// Recursively add children if present
		if (stat.isDirectory) {
		consoleObservableLogger.debug(`>>> Entering create(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},raw=${raw},parent=${parent},resolveTo=${resolveTo})`);

			// isDirectoryResolved is a very important indicator in the stat model that tells if the folder was fully resolved
			// the folder is fully resolved if either it has a list of children or the client requested this by using the resolveTo
			// array of resource path to resolve.
			stat._isDirectoryResolved = !!raw.children || (!!resolveTo && resolveTo.some((r) => {
				return isEqualOrParent(r, stat.resource);
			}));

			// Recurse into children
			if (raw.children) {
				for (let i = 0, len = raw.children.length; i < len; i++) {
					const child = ExplorerItem.create(fileService, configService, filesConfigService, raw.children[i], stat, resolveTo);
					consoleObservableLogger.debug(`create(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},raw=${raw},parent=${parent},resolveTo=${resolveTo}): child → ${child}`);
					stat.addChild(child);
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting create(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},raw=${raw},parent=${parent},resolveTo=${resolveTo})`);
		return stat;
	}

	/**
	 * Merges the stat which was resolved from the disk with the local stat by copying over properties
	 * and children. The merge will only consider resolved stat elements to avoid overwriting data which
	 * exists locally.
	 */
	static mergeLocalWithDisk(disk: ExplorerItem, local: ExplorerItem): void {
		if (disk.resource.toString() !== local.resource.toString()) {
			consoleObservableLogger.debug(`>>> Entering mergeLocalWithDisk(disk=${disk},local=${local})`);
			consoleObservableLogger.debug(`<<< Exiting mergeLocalWithDisk(disk=${disk},local=${local})`);
			return; // Merging only supported for stats with the same resource
		}

		// Stop merging when a folder is not resolved to avoid loosing local data
		const mergingDirectories = disk.isDirectory || local.isDirectory;
		if (mergingDirectories && local._isDirectoryResolved && !disk._isDirectoryResolved) {
			return;
		}

		// Properties
		local.resource = disk.resource;
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local.resource → ${local.resource}`);
		if (!local.isRoot) {
			local.updateName(disk.name);
		}
		local._isDirectory = disk.isDirectory;
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local._isDirectory → ${local._isDirectory}`);
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local._mtime → ${local._mtime}`);
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local._isDirectoryResolved → ${local._isDirectoryResolved}`);
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local._isSymbolicLink → ${local._isSymbolicLink}`);
		consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): local.error → ${local.error}`);
		local._mtime = disk.mtime;
		local._isDirectoryResolved = disk._isDirectoryResolved;
		local._isSymbolicLink = disk.isSymbolicLink;
		local.error = disk.error;

		// Merge Children if resolved
		if (mergingDirectories && disk._isDirectoryResolved) {

			// Map resource => stat
			const oldLocalChildren = new ResourceMap<ExplorerItem>();
			consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): oldLocalChildren → ${oldLocalChildren}`);
			local.children.forEach(child => {
				oldLocalChildren.set(child.resource, child);
			});

			// Clear current children
			local.children.clear();

			// Merge received children
			disk.children.forEach(diskChild => {
				const formerLocalChild = oldLocalChildren.get(diskChild.resource);
				consoleObservableLogger.debug(`mergeLocalWithDisk(disk=${disk},local=${local}): formerLocalChild → ${formerLocalChild}`);
				// Existing child: merge
				if (formerLocalChild) {
					ExplorerItem.mergeLocalWithDisk(diskChild, formerLocalChild);
					local.addChild(formerLocalChild);
					oldLocalChildren.delete(diskChild.resource);
				}

				// New child: add
				else {
					local.addChild(diskChild);
				}
			});

			oldLocalChildren.forEach(oldChild => {
				if (oldChild instanceof NewExplorerItem) {
					local.addChild(oldChild);
				}
			});
		}
	}

	/**
	 * Adds a child element to this folder.
	 */
	addChild(child: ExplorerItem): void {
		consoleObservableLogger.debug(`>>> Entering addChild(child=${child})`);
		// Inherit some parent properties to child
		child._parent = this;
		consoleObservableLogger.debug(`addChild(child=${child}): child._parent → ${child._parent}`);
		child.updateResource(false);
		this.children.set(this.getPlatformAwareName(child.name), child);
		consoleObservableLogger.debug(`<<< Exiting addChild(child=${child})`);
	}

	getChild(name: string): ExplorerItem | undefined {
		consoleObservableLogger.debug(`>>> Entering getChild(name=${name})`);
		consoleObservableLogger.debug(`<<< Exiting getChild(name=${name})`);
		return this.children.get(this.getPlatformAwareName(name));
	}

	fetchChildren(sortOrder: SortOrder): ExplorerItem[] | Promise<ExplorerItem[]> {
		const nestingConfig = this.configService.getValue<IFilesConfiguration>({ resource: this.root.resource }).explorer.fileNesting;
		consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): nestingConfig → ${nestingConfig}`);

		// fast path when the children can be resolved sync
		if (nestingConfig.enabled && this.nestedChildren) {
			consoleObservableLogger.debug(`>>> Entering fetchChildren(sortOrder=${sortOrder})`);
			consoleObservableLogger.error(`Exception in fetchChildren(sortOrder=${sortOrder}): ${(e as Error).message}`, e);
			consoleObservableLogger.debug(`<<< Exiting fetchChildren(sortOrder=${sortOrder})`);
			return this.nestedChildren;
		}

		return (async () => {
			if (!this._isDirectoryResolved) {
				// Resolve metadata only when the mtime is needed since this can be expensive
				// Mtime is only used when the sort order is 'modified'
				const resolveMetadata = sortOrder === SortOrder.Modified;
				consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): resolveMetadata → ${resolveMetadata}`);
				consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): this.error → ${this.error}`);
				this.error = undefined;
				try {
					const stat = await this.fileService.resolve(this.resource, { resolveSingleChildDescendants: true, resolveMetadata });
					const resolved = ExplorerItem.create(this.fileService, this.configService, this.filesConfigService, stat, this);
					ExplorerItem.mergeLocalWithDisk(resolved, this);
				} catch (e) {
					this.error = e;
					throw e;
				}
				this._isDirectoryResolved = true;
			}

			consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): this._isDirectoryResolved → ${this._isDirectoryResolved}`);
			const items: ExplorerItem[] = [];
			if (nestingConfig.enabled) {
				const fileChildren: [string, ExplorerItem][] = [];
				const dirChildren: [string, ExplorerItem][] = [];
				for (const child of this.children.entries()) {
					child[1].nestedParent = undefined;
					if (child[1].isDirectory) {
						dirChildren.push(child);
					} else {
						fileChildren.push(child);
					}
				}

				const nested = this.fileNester.nest(
					fileChildren.map(([name]) => name),
					this.getPlatformAwareName(this.name));

				for (const [fileEntryName, fileEntryItem] of fileChildren) {
					const nestedItems = nested.get(fileEntryName);
					if (nestedItems !== undefined) {
						fileEntryItem.nestedChildren = [];
						consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): fileEntryItem.nestedChildren → ${fileEntryItem.nestedChildren}`);
						for (const name of nestedItems.keys()) {
							const child = assertReturnsDefined(this.children.get(name));
							fileEntryItem.nestedChildren.push(child);
							child.nestedParent = fileEntryItem;
							consoleObservableLogger.debug(`fetchChildren(sortOrder=${sortOrder}): child.nestedParent → ${child.nestedParent}`);
						}
						items.push(fileEntryItem);
					} else {
						fileEntryItem.nestedChildren = undefined;
					}
				}

				for (const [_, dirEntryItem] of dirChildren.values()) {
					items.push(dirEntryItem);
				}
			} else {
				this.children.forEach(child => {
					items.push(child);
				});
			}
			return items;
		})();
	}

	private _fileNester: ExplorerFileNestingTrie | undefined;
	private get fileNester(): ExplorerFileNestingTrie {
		if (!this.root._fileNester) {
			const nestingConfig = this.configService.getValue<IFilesConfiguration>({ resource: this.root.resource }).explorer.fileNesting;
			const patterns = Object.entries(nestingConfig.patterns)
				.filter(entry =>
					typeof (entry[0]) === 'string' && typeof (entry[1]) === 'string' && entry[0] && entry[1])
				.map(([parentPattern, childrenPatterns]) =>
					[
						this.getPlatformAwareName(parentPattern.trim()),
						childrenPatterns.split(',').map(p => this.getPlatformAwareName(p.trim().replace(/\u200b/g, '').trim()))
							.filter(p => p !== '')
					] as [string, string[]]);

			this.root._fileNester = new ExplorerFileNestingTrie(patterns);
		}
		return this.root._fileNester;
	}

	/**
	 * Removes a child element from this folder.
	 */
	removeChild(child: ExplorerItem): void {
		consoleObservableLogger.debug(`>>> Entering removeChild(child=${child})`);
		this.nestedChildren = undefined;
		this.children.delete(this.getPlatformAwareName(child.name));
		consoleObservableLogger.debug(`removeChild(child=${child}): this.nestedChildren → ${this.nestedChildren}`);
	}

	forgetChildren(): void {
		consoleObservableLogger.debug('>>> Entering forgetChildren()');
		this.children.clear();
		this.nestedChildren = undefined;
		this._isDirectoryResolved = false;
		consoleObservableLogger.debug(`forgetChildren(): this.nestedChildren → ${this.nestedChildren}`);
		consoleObservableLogger.debug(`forgetChildren(): this._fileNester → ${this._fileNester}`);
		this._fileNester = undefined;
	}

	private getPlatformAwareName(name: string): string {
		consoleObservableLogger.debug(`>>> Entering getPlatformAwareName(name=${name})`);
		consoleObservableLogger.debug(`<<< Exiting getPlatformAwareName(name=${name})`);
		return this.fileService.hasCapability(this.resource, FileSystemProviderCapabilities.PathCaseSensitive) ? name : name.toLowerCase();
	}

	/**
	 * Moves this element under a new parent element.
	 */
	move(newParent: ExplorerItem): void {
		consoleObservableLogger.debug(`>>> Entering move(newParent=${newParent})`);
		this.nestedParent?.removeChild(this);
		this._parent?.removeChild(this);
		newParent.removeChild(this); // make sure to remove any previous version of the file if any
		newParent.addChild(this);
		this.updateResource(true);
		consoleObservableLogger.debug(`<<< Exiting move(newParent=${newParent})`);
	}

	private updateResource(recursive: boolean): void {
		if (this._parent) {
			consoleObservableLogger.debug(`>>> Entering updateResource(recursive=${recursive})`);
			consoleObservableLogger.debug(`<<< Exiting updateResource(recursive=${recursive})`);
			this.resource = joinPath(this._parent.resource, this.name);
		}

		if (recursive) {
			if (this.isDirectory) {
				this.children.forEach(child => {
					child.updateResource(true);
				});
			}
		}
	}

	/**
	 * Tells this stat that it was renamed. This requires changes to all children of this stat (if any)
	 * so that the path property can be updated properly.
	 */
	rename(renamedStat: { name: string; mtime?: number }): void {
	consoleObservableLogger.debug(`>>> Entering rename(renamedStat=${renamedStat})`);

		// Merge a subset of Properties that can change on rename
		this.updateName(renamedStat.name);
		this._mtime = renamedStat.mtime;

		consoleObservableLogger.debug(`rename(renamedStat=${renamedStat}): this._mtime → ${this._mtime}`);
		// Update Paths including children
		this.updateResource(true);
		consoleObservableLogger.debug(`<<< Exiting rename(renamedStat=${renamedStat})`);
	}

	/**
	 * Returns a child stat from this stat that matches with the provided path.
	 * Will return "null" in case the child does not exist.
	 */
	find(resource: URI): ExplorerItem | null {
		// Return if path found
		// For performance reasons try to do the comparison as fast as possible
		const ignoreCase = !this.fileService.hasCapability(resource, FileSystemProviderCapabilities.PathCaseSensitive);
		if (resource && this.resource.scheme === resource.scheme && equalsIgnoreCase(this.resource.authority, resource.authority) &&
			(ignoreCase ? startsWithIgnoreCase(resource.path, this.resource.path) : resource.path.startsWith(this.resource.path))) {
			consoleObservableLogger.debug(`>>> Entering find(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting find(resource=${resource})`);
			return this.findByPath(rtrim(resource.path, posix.sep), this.resource.path.length, ignoreCase);
		}

		return null; //Unable to find
	}

	private findByPath(path: string, index: number, ignoreCase: boolean): ExplorerItem | null {
		if (isEqual(rtrim(this.resource.path, posix.sep), path, ignoreCase)) {
			consoleObservableLogger.debug(`>>> Entering findByPath(path=${path},index=${index},ignoreCase=${ignoreCase})`);
			consoleObservableLogger.debug(`<<< Exiting findByPath(path=${path},index=${index},ignoreCase=${ignoreCase})`);
			return this;
		}

		if (this.isDirectory) {
			// Ignore separtor to more easily deduct the next name to search
			while (index < path.length && path[index] === posix.sep) {
				index++;
			}

			let indexOfNextSep = path.indexOf(posix.sep, index);
			consoleObservableLogger.debug(`findByPath(path=${path},index=${index},ignoreCase=${ignoreCase}): indexOfNextSep → ${indexOfNextSep}`);
			if (indexOfNextSep === -1) {
				// If there is no separator take the remainder of the path
				indexOfNextSep = path.length;
			}
			// The name to search is between two separators
			const name = path.substring(index, indexOfNextSep);
			consoleObservableLogger.debug(`findByPath(path=${path},index=${index},ignoreCase=${ignoreCase}): name → ${name}`);

			const child = this.children.get(this.getPlatformAwareName(name));
			consoleObservableLogger.debug(`findByPath(path=${path},index=${index},ignoreCase=${ignoreCase}): child → ${child}`);

			if (child) {
				// We found a child with the given name, search inside it
				return child.findByPath(path, indexOfNextSep, ignoreCase);
			}
		}

		return null;
	}

	// Find
	private markedAsFindResult = false;
	isMarkedAsFiltered(): boolean {
		consoleObservableLogger.debug('>>> Entering isMarkedAsFiltered()');
		consoleObservableLogger.debug('<<< Exiting isMarkedAsFiltered()');
		return this.markedAsFindResult;
	}

	markItemAndParentsAsFiltered(): void {
		consoleObservableLogger.debug('>>> Entering markItemAndParentsAsFiltered()');
		this.markedAsFindResult = true;
		this.parent?.markItemAndParentsAsFiltered();
		consoleObservableLogger.debug(`markItemAndParentsAsFiltered(): this.markedAsFindResult → ${this.markedAsFindResult}`);
	}

	unmarkItemAndChildren(): void {
		consoleObservableLogger.debug('>>> Entering unmarkItemAndChildren()');
		this.markedAsFindResult = false;
		this.children.forEach(child => child.unmarkItemAndChildren());
		consoleObservableLogger.debug('<<< Exiting unmarkItemAndChildren()');
	}
}

export class NewExplorerItem extends ExplorerItem {
	constructor(fileService: IFileService, configService: IConfigurationService, filesConfigService: IFilesConfigurationService, parent: ExplorerItem, isDirectory: boolean) {
		super(URI.file(''), fileService, configService, filesConfigService, parent, isDirectory);
		consoleObservableLogger.debug(`>>> Entering constructor(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},parent=${parent},isDirectory=${isDirectory})`);
		this._isDirectoryResolved = true;
		consoleObservableLogger.debug(`constructor(fileService=${fileService},configService=${configService},filesConfigService=${filesConfigService},parent=${parent},isDirectory=${isDirectory}): this._isDirectoryResolved → ${this._isDirectoryResolved}`);
	}
}
