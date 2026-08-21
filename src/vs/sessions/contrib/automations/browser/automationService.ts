consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { derived, IObservable, ISettableObservable, observableValue, transaction } from '../../../../base/common/observable.js';
import { URI, UriComponents } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IAutomation, IAutomationSnapshotImportResult, IGuardedAutomationSnapshotRemovalResult } from '../../../services/sessions/common/sessionsProvider.js';
import {
	AutomationRunTrigger,
	AutomationTarget,
	AutomationWorkspaceIsolation,
	IAutomationDescriptor,
	IAutomationRun,
} from '../../../../workbench/contrib/chat/common/automations/automation.js';
import {
	type AutomationMutationGuard,
	IAutomationRunClaim,
	IAutomationService,
	ICreateAutomationOptions,
	IGuardedAutomationUpdateResult,
	serializeAutomationEditableState,
	IUpdateAutomationOptions,
	IAutomationStore,
	IUpdateAutomationRunOptions,
} from '../../../../workbench/contrib/chat/common/automations/automationService.js';
import { publishAutomationCreated, publishAutomationDeleted, publishAutomationUpdated } from '../../../../workbench/contrib/chat/common/automations/automationTelemetry.js';
import { computeNextRunAt } from '../../../../workbench/contrib/chat/common/automations/schedule.js';
import { ChatPermissionLevel, isChatPermissionLevel } from '../../../../workbench/contrib/chat/common/constants.js';
import { AUTOMATION_STORAGE_KEY, IAutomationStorageService } from '../common/automationStorageService.js';

const LEGACY_SCHEMA_VERSIONS = new Set([1, 2]);
const CURRENT_SCHEMA_VERSION = 3;

const MAX_RUNS_PER_AUTOMATION = 50;

interface ISerializedAutomationBase {
	readonly id: string;
	readonly name: string;
	readonly prompt: string;
	readonly schedule: IAutomationDescriptor['schedule'];
	readonly modelId?: string;
	readonly mode?: string;
	readonly permissionLevel?: string;
	readonly enabled: boolean;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly lastRunAt?: string;
	readonly nextRunAt?: string;
}

type ISerializedAutomationTarget =
	| {
		readonly kind: 'workspace';
		readonly folderUri: UriComponents;
		readonly providerId?: string;
		readonly sessionTypeId?: string;
		readonly isolation: AutomationWorkspaceIsolation;
	}
	| {
		readonly kind: 'quickChat';
		readonly providerId: string;
		readonly sessionTypeId: string;
	};

interface ISerializedAutomation extends ISerializedAutomationBase {
	readonly target: ISerializedAutomationTarget;
}

interface ILegacySerializedAutomation extends ISerializedAutomationBase {
	readonly isQuickChat?: boolean;
	readonly folderUri?: UriComponents;
	readonly providerId?: string;
	readonly sessionTypeId?: string;
	readonly isolationMode?: string;
	readonly branch?: string;
}

interface ISerializedLedger {
	readonly schemaVersion: 3;
	// Optimistic-concurrency counter. 0 for legacy blobs without this field.
	readonly revision?: number;
	readonly automations: readonly ISerializedAutomation[];
	readonly runs: readonly (Omit<IAutomationRun, 'sessionResource'> & { readonly sessionResource?: string })[];
}

interface ILegacySerializedLedger {
	readonly schemaVersion: 1 | 2;
	readonly revision?: number;
	readonly automations: readonly ILegacySerializedAutomation[];
	readonly runs: readonly (Omit<IAutomationRun, 'sessionResource'> & { readonly sessionResource?: string })[];
}

interface ILedger {
	readonly automations: readonly IAutomationDescriptor[];
	readonly runs: readonly IAutomationRun[];
}

type ILedgerMutation<T> =
	| { readonly kind: 'commit'; readonly ledger: ILedger; readonly result: T }
	| { readonly kind: 'noChange'; readonly result: T };

const EMPTY_LEDGER: ILedger = Object.freeze({ automations: [], runs: [] });

type ReadLedgerResult =
	| { kind: 'ledger'; ledger: ILedger; revision: number }
	| { kind: 'unsupportedSchema' };

export class AutomationStore extends Disposable implements IAutomationStore {

	private readonly _automations: ISettableObservable<readonly IAutomationDescriptor[]>;
	private readonly _runs: ISettableObservable<readonly IAutomationRun[]>;
	private _now: () => Date;
	private readonly _runsForCache = new Map<string, IObservable<readonly IAutomationRun[]>>();

	private _lastSeenRevision = 0;

	readonly automations: IObservable<readonly IAutomationDescriptor[]>;
	readonly runs: IObservable<readonly IAutomationRun[]>;

	constructor(
		private readonly storageKey: string,
		@IStorageService private readonly storageService: IStorageService,
		@ILogService private readonly logService: ILogService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IAutomationStorageService private readonly automationStorageService: IAutomationStorageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService})`);
		const _start = Date.now();

		this._now = () => new Date();

		const result = this.readLedger(this.storageService.get(this.storageKey, StorageScope.APPLICATION));
		consoleObservableLogger.debug(`constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService}): result → ${result}`);
		consoleObservableLogger.info(`constructor(storageKey=${storageKey}, storageService=${storageService}, logService=${logService}, telemetryService=${telemetryService}, automationStorageService=${automationStorageService}): API call took ${Date.now() - _start} ms`);
		const initial = result.kind === 'ledger' ? result.ledger : EMPTY_LEDGER;
		if (result.kind === 'ledger') {
			consoleObservableLogger.debug(`constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService}): initial → ${initial}`);
			this._lastSeenRevision = result.revision;
		}
		this._automations = observableValue<readonly IAutomationDescriptor[]>(this, initial.automations);
		consoleObservableLogger.debug(`constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService}): this._lastSeenRevision → ${this._lastSeenRevision}`);
		this._runs = observableValue<readonly IAutomationRun[]>(this, initial.runs);
		this.automations = this._automations;
		this.runs = this._runs;

		this._register(this.storageService.onDidChangeValue(StorageScope.APPLICATION, this.storageKey, this._store)(() => {
			this.refreshFromStorage();
			consoleObservableLogger.debug(`<<< Exiting constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService})`);
			consoleObservableLogger.debug(`constructor(storageKey=${storageKey},storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService}): this.automations → ${this.automations}`);
		}));
	}

	/** Test-only: swap in a deterministic clock used by create/update. */
	setClockForTesting(now: () => Date): void {
		this._now = now;
		consoleObservableLogger.debug(`setClockForTesting(now=${now}): this._now → ${this._now}`);
	}

	getAutomation(id: string): IAutomationDescriptor | undefined {
		consoleObservableLogger.debug(`>>> Entering getAutomation(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getAutomation(id=${id})`);
		return this._automations.get().find(a => a.id === id);
	}

	runsFor(automationId: string): IObservable<readonly IAutomationRun[]> {
		let cached = this._runsForCache.get(automationId);
		consoleObservableLogger.debug(`runsFor(automationId=${automationId}): cached → ${cached}`);
		if (!cached) {
			consoleObservableLogger.debug(`>>> Entering runsFor(automationId=${automationId})`);
			cached = derived(this, reader => this._runs.read(reader).filter(r => r.automationId === automationId));
			consoleObservableLogger.debug(`<<< Exiting runsFor(automationId=${automationId})`);
			this._runsForCache.set(automationId, cached);
		}
		return cached;
	}

	async createAutomation(options: ICreateAutomationOptions, mutationGuard?: AutomationMutationGuard): Promise<IAutomationDescriptor> {
		consoleObservableLogger.debug(`>>> Entering createAutomation(options=${options},mutationGuard=${mutationGuard})`);
		const now = this._now();
		consoleObservableLogger.debug(`createAutomation(options=${options},mutationGuard=${mutationGuard}): now → ${now}`);
		const nowIso = now.toISOString();
		consoleObservableLogger.debug(`createAutomation(options=${options},mutationGuard=${mutationGuard}): nowIso → ${nowIso}`);
		const nextRun = computeNextRunAt(options.schedule, now);
		const automation: IAutomationDescriptor = Object.freeze({
			id: generateUuid(),
			name: options.name,
			prompt: options.prompt,
			schedule: options.schedule,
			target: normalizeAutomationTarget(options.target),
			modelId: options.modelId,
			mode: options.mode,
			permissionLevel: isChatPermissionLevel(options.permissionLevel) ? options.permissionLevel : undefined,
			enabled: options.enabled ?? true,
			createdAt: nowIso,
			updatedAt: nowIso,
			lastRunAt: undefined,
			nextRunAt: nextRun?.toISOString(),
		});
		await this.mutateLedger(ledger => ({
			kind: 'commit',
			ledger: { automations: [automation, ...ledger.automations], runs: ledger.runs },
			result: undefined,
		}), mutationGuard);
		publishAutomationCreated(this.telemetryService, automation);
		consoleObservableLogger.debug(`<<< Exiting createAutomation(options=${options},mutationGuard=${mutationGuard})`);
		return automation;
	}

	async updateAutomation(id: string, patch: IUpdateAutomationOptions): Promise<IAutomationDescriptor> {
		const now = this._now();
		consoleObservableLogger.debug(`>>> Entering updateAutomation(id=${id},patch=${patch})`);
		consoleObservableLogger.debug(`updateAutomation(id=${id},patch=${patch}): now → ${now}`);
		const result = await this.mutateLedger(ledger => {
			const current = ledger.automations.find(automation => automation.id === id);
			if (!current) {
				consoleObservableLogger.debug(`updateAutomation(id=${id},patch=${patch}): current → ${current}`);
				throw new Error(`Automation not found: ${id}`);
			}
			const updated = updateAutomation(current, patch, now);
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations.map(automation => automation.id === id ? updated : automation),
					runs: ledger.runs,
				},
				result: { current, updated },
			};
		});
		publishAutomationUpdated(this.telemetryService, result.current, result.updated);
		consoleObservableLogger.debug(`>>> Entering updateAutomation(current=${current},patch=${patch},now=${now})`);
		consoleObservableLogger.debug(`<<< Exiting updateAutomation(current=${current},patch=${patch},now=${now})`);
		return result.updated;
	}

	async updateAutomationIfUnchanged(id: string, patch: IUpdateAutomationOptions, expected: IAutomationDescriptor, mutationGuard?: AutomationMutationGuard): Promise<IGuardedAutomationUpdateResult> {
		const now = this._now();
		consoleObservableLogger.debug(`updateAutomationIfUnchanged(id=${id},patch=${patch},expected=${expected},mutationGuard=${mutationGuard}): now → ${now}`);
		let previous: IAutomationDescriptor | undefined;
		consoleObservableLogger.debug(`>>> Entering updateAutomationIfUnchanged(id=${id},patch=${patch},expected=${expected},mutationGuard=${mutationGuard})`);
		const result = await this.mutateLedger<IGuardedAutomationUpdateResult>(ledger => {
			const current = ledger.automations.find(automation => automation.id === id);
			if (!current || serializeAutomationEditableState(current) !== serializeAutomationEditableState(expected)) {
				consoleObservableLogger.debug(`updateAutomationIfUnchanged(id=${id},patch=${patch},expected=${expected},mutationGuard=${mutationGuard}): current → ${current}`);
				return {
					kind: 'noChange',
					result: { kind: 'conflict', current } as const,
				};
			}

			const updated = updateAutomation(current, patch, now);
			previous = current;
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations.map(automation => automation.id === id ? updated : automation),
					runs: ledger.runs,
				},
				result: { kind: 'updated', automation: updated } as const,
			};
		}, mutationGuard);
		consoleObservableLogger.debug(`updateAutomationIfUnchanged(id=${id},patch=${patch},expected=${expected},mutationGuard=${mutationGuard}): result → ${result}`);
		if (result.kind === 'conflict' || !previous) {
			return result;
		}

		publishAutomationUpdated(this.telemetryService, previous, result.automation);
		consoleObservableLogger.debug(`<<< Exiting updateAutomationIfUnchanged(id=${id},patch=${patch},expected=${expected},mutationGuard=${mutationGuard})`);
		return result;
	}

	async deleteAutomation(id: string, mutationGuard?: AutomationMutationGuard): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering deleteAutomation(id=${id},mutationGuard=${mutationGuard})`);
		const existing = await this.mutateLedger(ledger => {
			const automation = ledger.automations.find(automation => automation.id === id);
			if (!automation) {
				consoleObservableLogger.debug(`deleteAutomation(id=${id},mutationGuard=${mutationGuard}): automation → ${automation}`);
				return { kind: 'noChange', result: undefined };
			}
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations.filter(automation => automation.id !== id),
					runs: ledger.runs.filter(run => run.automationId !== id),
				},
				result: automation,
			};
		}, mutationGuard);
		if (!existing) {
			return;
		}

		this._runsForCache.delete(id);
		publishAutomationDeleted(this.telemetryService, existing);
		consoleObservableLogger.debug(`<<< Exiting deleteAutomation(id=${id},mutationGuard=${mutationGuard})`);
	}

	async importAutomationSnapshot(snapshot: IAutomation): Promise<IAutomationSnapshotImportResult> {
		const { automation, runs } = snapshot;
		consoleObservableLogger.debug(`>>> Entering importAutomationSnapshot(snapshot=${snapshot})`);
		return this.mutateLedger<IAutomationSnapshotImportResult>(ledger => {
			const existing = ledger.automations.find(candidate => candidate.id === automation.id);
			if (existing) {
				consoleObservableLogger.debug(`importAutomationSnapshot(snapshot=${snapshot}): existing → ${existing}`);
				const current: IAutomation = {
					automation: existing,
					runs: ledger.runs.filter(run => run.automationId === automation.id),
				};
				return areAutomationSnapshotsEqual(current, snapshot)
					? { kind: 'noChange', result: { kind: 'alreadyPresent' } as const }
					: { kind: 'noChange', result: { kind: 'conflict', current } as const };
			}
			return {
				kind: 'commit',
				ledger: {
					automations: [automation, ...ledger.automations],
					runs: [...runs, ...ledger.runs],
				},
				result: { kind: 'inserted' } as const,
			};
		});
	}

	async upsertAutomationSnapshot(snapshot: IAutomation): Promise<void> {
		const { automation, runs } = snapshot;
		await this.mutateLedger(ledger => {
			consoleObservableLogger.debug(`>>> Entering upsertAutomationSnapshot(snapshot=${snapshot})`);
			const existing = ledger.automations.find(candidate => candidate.id === automation.id);
			const existingRunIds = new Set(ledger.runs.map(run => run.id));
			consoleObservableLogger.debug(`upsertAutomationSnapshot(snapshot=${snapshot}): existing → ${existing}`);
			consoleObservableLogger.debug(`upsertAutomationSnapshot(snapshot=${snapshot}): existingRunIds → ${existingRunIds}`);
			const missingRuns = runs.filter(run => !existingRunIds.has(run.id));
			if (existing && JSON.stringify(serializeAutomation(existing)) === JSON.stringify(serializeAutomation(automation)) && missingRuns.length === 0) {
				consoleObservableLogger.debug(`<<< Exiting upsertAutomationSnapshot(snapshot=${snapshot})`);
				consoleObservableLogger.debug(`upsertAutomationSnapshot(snapshot=${snapshot}): missingRuns → ${missingRuns}`);
				return { kind: 'noChange', result: undefined };
			}
			return {
				kind: 'commit',
				ledger: {
					automations: existing
						? ledger.automations.map(candidate => candidate.id === automation.id ? automation : candidate)
						: [automation, ...ledger.automations],
					runs: [...missingRuns, ...ledger.runs],
				},
				result: undefined,
			};
		});
	}

	async removeAutomationSnapshotIfUnchanged(expected: IAutomation): Promise<IGuardedAutomationSnapshotRemovalResult> {
		consoleObservableLogger.debug(`>>> Entering removeAutomationSnapshotIfUnchanged(expected=${expected})`);
		const result = await this.mutateLedger<IGuardedAutomationSnapshotRemovalResult>(ledger => {
			const current = ledger.automations.find(candidate => candidate.id === expected.automation.id);
			if (!current) {
				consoleObservableLogger.debug(`removeAutomationSnapshotIfUnchanged(expected=${expected}): current → ${current}`);
				return { kind: 'noChange', result: { kind: 'missing' } };
			}
			const currentRuns = ledger.runs.filter(run => run.automationId === expected.automation.id);
			const currentSnapshot: IAutomation = { automation: current, runs: currentRuns };
			if (!areAutomationSnapshotsEqual(currentSnapshot, expected)) {
				consoleObservableLogger.debug(`removeAutomationSnapshotIfUnchanged(expected=${expected}): currentRuns → ${currentRuns}`);
				return {
					kind: 'noChange',
					result: { kind: 'conflict', current: currentSnapshot },
				};
			}
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations.filter(candidate => candidate.id !== expected.automation.id),
					runs: ledger.runs.filter(run => run.automationId !== expected.automation.id),
				},
				result: { kind: 'removed' },
			};
		});
		if (result.kind === 'removed') {
			consoleObservableLogger.debug(`removeAutomationSnapshotIfUnchanged(expected=${expected}): result → ${result}`);
			this._runsForCache.delete(expected.automation.id);
		}
		consoleObservableLogger.debug(`<<< Exiting removeAutomationSnapshotIfUnchanged(expected=${expected})`);
		return result;
	}

	async recordRunStart(automationId: string, trigger: AutomationRunTrigger, leaderWindowId: number): Promise<IAutomationRunClaim> {
		const now = this._now();
		consoleObservableLogger.debug(`recordRunStart(automationId=${automationId},trigger=${trigger},leaderWindowId=${leaderWindowId}): now → ${now}`);
		const startedAt = now.toISOString();
		const run: IAutomationRun = Object.freeze({
			id: generateUuid(),
			automationId,
			status: 'pending',
			trigger,
			startedAt,
			leaderWindowId,
		});
		consoleObservableLogger.debug(`>>> Entering recordRunStart(automationId=${automationId},trigger=${trigger},leaderWindowId=${leaderWindowId})`);
		return this.mutateLedger<IAutomationRunClaim>(ledger => {
			const automation = ledger.automations.find(automation => automation.id === automationId);
			if (!automation) {
				consoleObservableLogger.debug(`<<< Exiting recordRunStart(automationId=${automationId},trigger=${trigger},leaderWindowId=${leaderWindowId})`);
				throw new Error(`Automation not found: ${automationId}`);
			}
			// Claiming inside the compare-and-swap keeps at most one active run per
			// automation even when windows or agents race to start the same one.
			const activeRun = findActiveRun(ledger.runs, automationId);
			if (activeRun) {
				consoleObservableLogger.debug(`recordRunStart(automationId=${automationId},trigger=${trigger},leaderWindowId=${leaderWindowId}): activeRun → ${activeRun}`);
				return { kind: 'noChange', result: { claimed: false, run: activeRun } };
			}
			let automations = ledger.automations;
			if (trigger !== 'manual') {
				consoleObservableLogger.debug(`recordRunStart(automationId=${automationId},trigger=${trigger},leaderWindowId=${leaderWindowId}): automations → ${automations}`);
				const updatedAutomation: IAutomationDescriptor = Object.freeze({
					...automation,
					lastRunAt: startedAt,
					nextRunAt: computeNextRunAt(automation.schedule, now)?.toISOString(),
					updatedAt: startedAt,
				});
				automations = automations.map(automation => automation.id === automationId ? updatedAutomation : automation);
			}
			return {
				kind: 'commit',
				ledger: { automations, runs: [run, ...ledger.runs] },
				result: { claimed: true, run },
			};
		});
	}

	async updateRun(runId: string, patch: IUpdateAutomationRunOptions): Promise<IAutomationRun | undefined> {
		consoleObservableLogger.debug(`>>> Entering updateRun(runId=${runId},patch=${patch})`);
		return this.mutateLedger(ledger => {
			const current = ledger.runs.find(run => run.id === runId);
			if (!current) {
				consoleObservableLogger.debug(`<<< Exiting updateRun(runId=${runId},patch=${patch})`);
				consoleObservableLogger.debug(`updateRun(runId=${runId},patch=${patch}): current → ${current}`);
				return { kind: 'noChange', result: undefined };
			}
			const updated: IAutomationRun = Object.freeze({
				...current,
				status: patch.status ?? current.status,
				sessionResource: patch.sessionResource ?? current.sessionResource,
				completedAt: patch.completedAt ?? current.completedAt,
				errorMessage: patch.errorMessage ?? current.errorMessage,
			});
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations,
					runs: ledger.runs.map(run => run.id === runId ? updated : run),
				},
				result: updated,
			};
		});
	}

	async deleteRun(runId: string): Promise<void> {
		await this.mutateLedger(ledger => {
			consoleObservableLogger.debug(`>>> Entering deleteRun(runId=${runId})`);
			if (!ledger.runs.some(run => run.id === runId)) {
				consoleObservableLogger.debug(`<<< Exiting deleteRun(runId=${runId})`);
				return { kind: 'noChange', result: undefined };
			}
			return {
				kind: 'commit',
				ledger: {
					automations: ledger.automations,
					runs: ledger.runs.filter(run => run.id !== runId),
				},
				result: undefined,
			};
		});
	}

	getActiveRunFor(automationId: string): IAutomationRun | undefined {
		consoleObservableLogger.debug(`>>> Entering getActiveRunFor(automationId=${automationId})`);
		consoleObservableLogger.debug(`<<< Exiting getActiveRunFor(automationId=${automationId})`);
		return findActiveRun(this._runs.get(), automationId);
	}

	async markStaleRunsFailed(reason: string): Promise<void> {
		const completedAt = this._now().toISOString();
		consoleObservableLogger.debug(`markStaleRunsFailed(reason=${reason}): completedAt → ${completedAt}`);
		await this.mutateLedger(ledger => {
			consoleObservableLogger.debug(`>>> Entering markStaleRunsFailed(reason=${reason})`);
			let changed = false;
			const runs = ledger.runs.map(run => {
				if (run.status === 'pending' || run.status === 'running') {
					consoleObservableLogger.debug(`markStaleRunsFailed(reason=${reason}): changed → ${changed}`);
					changed = true;
					return Object.freeze({ ...run, status: 'failed' as const, completedAt, errorMessage: reason });
				}
				return run;
			});
			if (!changed) {
				consoleObservableLogger.debug(`<<< Exiting markStaleRunsFailed(reason=${reason})`);
				return { kind: 'noChange', result: undefined };
			}
			return {
				kind: 'commit',
				ledger: { automations: ledger.automations, runs },
				result: undefined,
			};
		});
	}

	//#region Persistence

	private async mutateLedger<T>(mutate: (ledger: ILedger) => ILedgerMutation<T>, mutationGuard?: AutomationMutationGuard): Promise<T> {
		let raw = await this.automationStorageService.read(this.storageKey);
		while (true) {
			const readResult = this.readLedger(raw);
			if (readResult.kind === 'unsupportedSchema') {
				throw new Error('Cannot modify automations: storage was written by a newer version');
			}

			this.acceptLedger(readResult.ledger, readResult.revision);
			const mutation = mutate(readResult.ledger);
			if (mutation.kind === 'noChange') {
				return mutation.result;
			}

			const ledger: ILedger = {
				automations: mutation.ledger.automations,
				runs: trimRunsPerAutomation(mutation.ledger.runs, MAX_RUNS_PER_AUTOMATION),
			};
			const revision = readResult.revision + 1;
			const serialized: ISerializedLedger = {
				schemaVersion: CURRENT_SCHEMA_VERSION,
				revision,
				automations: ledger.automations.map(serializeAutomation),
				runs: ledger.runs.map(run => ({ ...run, sessionResource: run.sessionResource?.toString() })),
			};
			const newValue = JSON.stringify(serialized);
			mutationGuard?.();
			const writeResult = await this.automationStorageService.compareAndSwap(this.storageKey, raw, newValue);
			if (writeResult.swapped) {
				this.setLedger(ledger, revision);
				return mutation.result;
			}
			if (writeResult.currentValue === raw) {
				throw new Error('Automation storage rejected an unchanged compare-and-swap value.');
			}
			raw = writeResult.currentValue;
		}
	}

	private acceptLedger(ledger: ILedger, revision: number): void {
		if (revision < this._lastSeenRevision) {
			consoleObservableLogger.debug(`>>> Entering acceptLedger(ledger=${ledger},revision=${revision})`);
			consoleObservableLogger.debug(`<<< Exiting acceptLedger(ledger=${ledger},revision=${revision})`);
			return;
		}
		this.setLedger(ledger, revision);
	}

	private setLedger(ledger: ILedger, revision: number): void {
		this._lastSeenRevision = revision;
		transaction(tx => {
			consoleObservableLogger.debug(`>>> Entering setLedger(ledger=${ledger},revision=${revision})`);
			this._automations.set(ledger.automations, tx);
			consoleObservableLogger.debug(`<<< Exiting setLedger(ledger=${ledger},revision=${revision})`);
			this._runs.set(ledger.runs, tx);
		});
	}

	private refreshFromStorage(): void {
		const result = this.readLedger(this.storageService.get(this.storageKey, StorageScope.APPLICATION));
		consoleObservableLogger.debug(`refreshFromStorage(): result → ${result}`);
		consoleObservableLogger.debug('>>> Entering refreshFromStorage()'); const _start = Date.now();
		if (result.kind === 'unsupportedSchema') {
			consoleObservableLogger.info(`refreshFromStorage(): API call took ${Date.now() - _start} ms`);
			return;
		}

		this.acceptLedger(result.ledger, result.revision);
		consoleObservableLogger.debug('<<< Exiting refreshFromStorage()');
	}

	private readLedger(raw: string | undefined): ReadLedgerResult {
		if (!raw) {
			consoleObservableLogger.debug(`>>> Entering readLedger(raw=${raw})`);
			consoleObservableLogger.error(`Exception in readLedger(raw=${raw}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting readLedger(raw=${raw})`);
			return { kind: 'ledger', ledger: EMPTY_LEDGER, revision: 0 };
		}
		try {
			const parsed = JSON.parse(raw) as ISerializedLedger | ILegacySerializedLedger;
			consoleObservableLogger.debug(`readLedger(raw=${raw}): parsed → ${parsed}`);
			if (typeof parsed?.schemaVersion === 'number' && parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
				this.logService.warn(`[AutomationService] Ledger has schema v${parsed.schemaVersion}; this build only supports v${CURRENT_SCHEMA_VERSION}. Entering read-only mode.`);
				return { kind: 'unsupportedSchema' };
			}
			if (parsed?.schemaVersion !== CURRENT_SCHEMA_VERSION && !LEGACY_SCHEMA_VERSIONS.has(parsed?.schemaVersion)) {
				this.logService.warn(`[AutomationService] Unsupported ledger schema version ${parsed?.schemaVersion}; ignoring.`);
				return { kind: 'ledger', ledger: EMPTY_LEDGER, revision: 0 };
			}
			const automations: IAutomationDescriptor[] = [];
			if (parsed.schemaVersion === CURRENT_SCHEMA_VERSION) {
				const entries = Array.isArray(parsed.automations) ? parsed.automations : [];
				for (const entry of entries) {
					try {
						const automation = deserializeAutomation(entry);
						if (automation) {
							automations.push(automation);
						} else {
							this.logService.warn(`[AutomationService] Dropping persisted automation ${entry?.id} with an invalid target.`);
						}
					} catch (err) {
						this.logService.warn(`[AutomationService] Dropping malformed persisted automation ${entry?.id}.`, err);
					}
				}
			} else {
				const entries = Array.isArray(parsed.automations) ? parsed.automations : [];
				consoleObservableLogger.debug(`readLedger(raw=${raw}): entries → ${entries}`);
				for (const entry of entries) {
					try {
						const automation = deserializeLegacyAutomation(entry);
						consoleObservableLogger.debug(`readLedger(raw=${raw}): automation → ${automation}`);
						if (automation) {
							automations.push(automation);
						} else {
							this.logService.warn(`[AutomationService] Dropping persisted automation ${entry?.id} with an invalid legacy target.`);
						}
					} catch (err) {
						this.logService.warn(`[AutomationService] Dropping malformed persisted automation ${entry?.id}.`, err);
					}
				}
			}
			const validIds = new Set(automations.map(a => a.id));
			consoleObservableLogger.debug(`readLedger(raw=${raw}): validIds → ${validIds}`);
			const serializedRuns = Array.isArray(parsed.runs) ? parsed.runs : [];
			consoleObservableLogger.debug(`readLedger(raw=${raw}): serializedRuns → ${serializedRuns}`);
			const runs = serializedRuns
				.filter(r => !!r && typeof r === 'object' && validIds.has(r.automationId))
				.map(r => Object.freeze({ ...r, sessionResource: r.sessionResource ? URI.parse(r.sessionResource) : undefined }));
			const revision = typeof parsed.revision === 'number' ? parsed.revision : 0;
			consoleObservableLogger.debug(`readLedger(raw=${raw}): revision → ${revision}`);
			return { kind: 'ledger', ledger: { automations, runs: trimRunsPerAutomation(runs, MAX_RUNS_PER_AUTOMATION) }, revision };
		} catch (err) {
			this.logService.error('[AutomationService] Failed to parse automations ledger; resetting.', err);
			return { kind: 'ledger', ledger: EMPTY_LEDGER, revision: 0 };
		}
	}

	//#endregion
}

export class AutomationService extends AutomationStore implements IAutomationService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IStorageService storageService: IStorageService,
		@ILogService logService: ILogService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IAutomationStorageService automationStorageService: IAutomationStorageService,
	) {
		super(AUTOMATION_STORAGE_KEY, storageService, logService, telemetryService, automationStorageService);
		consoleObservableLogger.debug(`>>> Entering constructor(storageService=${storageService},logService=${logService},telemetryService=${telemetryService},automationStorageService=${automationStorageService})`);
	}

	startStaleRunRecovery(reason: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering startStaleRunRecovery(reason=${reason})`);
		consoleObservableLogger.debug(`<<< Exiting startStaleRunRecovery(reason=${reason})`);
		return this.markStaleRunsFailed(reason);
	}

	stopStaleRunRecovery(): void { }
}

function serializeAutomation(a: IAutomationDescriptor): ISerializedAutomation {
	consoleObservableLogger.debug(`>>> Entering serializeAutomation(a=${a})`);
	consoleObservableLogger.debug(`<<< Exiting serializeAutomation(a=${a})`);
	return {
		id: a.id,
		name: a.name,
		prompt: a.prompt,
		schedule: a.schedule,
		target: serializeAutomationTarget(a.target),
		modelId: a.modelId,
		mode: a.mode,
		permissionLevel: a.permissionLevel,
		enabled: a.enabled,
		createdAt: a.createdAt,
		updatedAt: a.updatedAt,
		lastRunAt: a.lastRunAt,
		nextRunAt: a.nextRunAt,
	};
}

function areAutomationSnapshotsEqual(first: IAutomation, second: IAutomation): boolean {
	consoleObservableLogger.debug(`>>> Entering areAutomationSnapshotsEqual(first=${first},second=${second})`);
	const normalizeRuns = (runs: readonly IAutomationRun[]) => runs.map(run => ({ ...run, sessionResource: run.sessionResource?.toString() }));
	consoleObservableLogger.debug(`<<< Exiting areAutomationSnapshotsEqual(first=${first},second=${second})`);
	return JSON.stringify(serializeAutomation(first.automation)) === JSON.stringify(serializeAutomation(second.automation))
		&& JSON.stringify(normalizeRuns(first.runs)) === JSON.stringify(normalizeRuns(second.runs));
}

function deserializeAutomation(s: ISerializedAutomation): IAutomationDescriptor | undefined {
	consoleObservableLogger.debug(`>>> Entering deserializeAutomation(s=${s})`);
	const target = deserializeAutomationTarget(s.target);
	consoleObservableLogger.debug(`deserializeAutomation(s=${s}): target → ${target}`);
	return target ? createAutomationFromSerialized(s, target) : undefined;
}

function deserializeLegacyAutomation(s: ILegacySerializedAutomation): IAutomationDescriptor | undefined {
	let target: AutomationTarget;
	if (s.isQuickChat === true) {
		consoleObservableLogger.debug(`>>> Entering deserializeLegacyAutomation(s=${s})`);
		if (!s.providerId || !s.sessionTypeId) {
			return undefined;
		}
		consoleObservableLogger.debug(`<<< Exiting deserializeLegacyAutomation(s=${s})`);
		target = createQuickChatAutomationTarget(s.providerId, s.sessionTypeId);
	} else {
		if (!s.folderUri) {
			return undefined;
		}
		target = createWorkspaceAutomationTarget(
			URI.revive(s.folderUri),
			s.providerId,
			s.sessionTypeId,
			deserializeLegacyIsolation(s.isolationMode, s.branch),
		);
	}
	consoleObservableLogger.debug(`>>> Entering createAutomationFromSerialized(s=${s},target=${target})`);
	consoleObservableLogger.debug(`<<< Exiting createAutomationFromSerialized(s=${s},target=${target})`);
	return createAutomationFromSerialized(s, target);
}

function createAutomationFromSerialized(s: ISerializedAutomationBase, target: AutomationTarget): IAutomationDescriptor {
	// Default to most restrictive if the persisted value is invalid.
	const permissionLevel = isChatPermissionLevel(s.permissionLevel)
		? s.permissionLevel
		: ChatPermissionLevel.Default;

	return Object.freeze({
		id: s.id,
		name: s.name,
		prompt: s.prompt,
		schedule: s.schedule,
		target,
		modelId: s.modelId,
		mode: s.mode,
		permissionLevel,
		enabled: s.enabled,
		createdAt: s.createdAt,
		updatedAt: s.updatedAt,
		lastRunAt: s.lastRunAt,
		nextRunAt: s.nextRunAt,
	});
}

function updateAutomation(current: IAutomationDescriptor, patch: IUpdateAutomationOptions, now: Date): IAutomationDescriptor {
	const merged = mergeAutomation(current, patch);
	consoleObservableLogger.debug(`updateAutomation(current=${current},patch=${patch},now=${now}): merged → ${merged}`);
	const scheduleChanged = patch.schedule !== undefined;
	const enabledChanged = patch.enabled !== undefined;
	consoleObservableLogger.debug(`<<< Exiting updateAutomation(id=${id},patch=${patch})`);
	return Object.freeze({
		...merged,
		updatedAt: now.toISOString(),
		nextRunAt: (scheduleChanged || (enabledChanged && merged.enabled))
			? computeNextRunAt(merged.schedule, now)?.toISOString()
			: merged.nextRunAt,
	});
}

function mergeAutomation(current: IAutomationDescriptor, patch: IUpdateAutomationOptions): IAutomationDescriptor {
	consoleObservableLogger.debug(`>>> Entering mergeAutomation(current=${current},patch=${patch})`);
	consoleObservableLogger.debug(`<<< Exiting mergeAutomation(current=${current},patch=${patch})`);
	return {
		...current,
		name: patch.name ?? current.name,
		prompt: patch.prompt ?? current.prompt,
		schedule: patch.schedule ?? current.schedule,
		target: patch.target ? normalizeAutomationTarget(patch.target) : current.target,
		modelId: patch.modelId === null ? undefined : (patch.modelId ?? current.modelId),
		mode: patch.mode === null ? undefined : (patch.mode ?? current.mode),
		permissionLevel: patch.permissionLevel === null ? undefined : (patch.permissionLevel && isChatPermissionLevel(patch.permissionLevel) ? patch.permissionLevel : current.permissionLevel),
		enabled: patch.enabled ?? current.enabled,
	};
}

function normalizeAutomationTarget(target: AutomationTarget): AutomationTarget {
	if (target.kind === 'quickChat') {
		consoleObservableLogger.debug(`>>> Entering normalizeAutomationTarget(target=${target})`);
		if (!target.providerId || !target.sessionTypeId) {
			throw new Error('Workspace-less automation requires a providerId and sessionTypeId.');
		}
		consoleObservableLogger.debug(`<<< Exiting normalizeAutomationTarget(target=${target})`);
		return createQuickChatAutomationTarget(target.providerId, target.sessionTypeId);
	}
	if (!target.folderUri) {
		throw new Error('Workspace-backed automation requires a folderUri.');
	}
	return createWorkspaceAutomationTarget(
		target.folderUri,
		target.providerId,
		target.sessionTypeId,
		target.isolation,
	);
}

function serializeAutomationTarget(target: AutomationTarget): ISerializedAutomationTarget {
	consoleObservableLogger.debug(`>>> Entering serializeAutomationTarget(target=${target})`);
	consoleObservableLogger.debug(`<<< Exiting serializeAutomationTarget(target=${target})`);
	return target.kind === 'quickChat'
		? { kind: 'quickChat', providerId: target.providerId, sessionTypeId: target.sessionTypeId }
		: {
			kind: 'workspace',
			folderUri: target.folderUri.toJSON(),
			providerId: target.providerId,
			sessionTypeId: target.sessionTypeId,
			isolation: target.isolation,
		};
}

function deserializeAutomationTarget(target: ISerializedAutomationTarget): AutomationTarget | undefined {
	if (target?.kind === 'quickChat') {
		consoleObservableLogger.debug(`>>> Entering deserializeAutomationTarget(target=${target})`);
		return target.providerId && target.sessionTypeId
			? createQuickChatAutomationTarget(target.providerId, target.sessionTypeId)
			: undefined;
	}
	if (target?.kind !== 'workspace' || !target.folderUri || !isAutomationWorkspaceIsolation(target.isolation)) {
		return undefined;
	}
	return createWorkspaceAutomationTarget(
		URI.revive(target.folderUri),
		target.providerId,
		target.sessionTypeId,
		target.isolation,
	);
}

function deserializeLegacyIsolation(isolationMode: string | undefined, branch: string | undefined): AutomationWorkspaceIsolation {
	if (isolationMode === 'worktree') {
		consoleObservableLogger.debug(`>>> Entering deserializeLegacyIsolation(isolationMode=${isolationMode},branch=${branch})`);
	consoleObservableLogger.debug(`<<< Exiting deserializeLegacyIsolation(isolationMode=${isolationMode},branch=${branch})`);
		return branch ? { kind: 'worktree', branch } : { kind: 'default' };
	}
	return isolationMode === 'workspace' ? { kind: 'folder' } : { kind: 'default' };
}

function normalizeAutomationWorkspaceIsolation(isolation: AutomationWorkspaceIsolation): AutomationWorkspaceIsolation {
	if (isolation?.kind === 'default') {
		consoleObservableLogger.debug(`>>> Entering normalizeAutomationWorkspaceIsolation(isolation=${isolation})`);
		consoleObservableLogger.debug(`<<< Exiting normalizeAutomationWorkspaceIsolation(isolation=${isolation})`);
		return Object.freeze({ kind: 'default' });
	}
	if (isolation?.kind === 'folder') {
		return Object.freeze({ kind: 'folder' });
	}
	if (isolation?.kind === 'worktree' && isolation.branch) {
		return Object.freeze({ kind: 'worktree', branch: isolation.branch });
	}
	if (isolation?.kind === 'worktree') {
		throw new Error('Worktree automation requires a branch.');
	}
	throw new Error('Workspace-backed automation requires a valid isolation mode.');
}

function createQuickChatAutomationTarget(providerId: string, sessionTypeId: string): AutomationTarget {
	consoleObservableLogger.debug(`>>> Entering createQuickChatAutomationTarget(providerId=${providerId},sessionTypeId=${sessionTypeId})`);
	consoleObservableLogger.debug(`<<< Exiting createQuickChatAutomationTarget(providerId=${providerId},sessionTypeId=${sessionTypeId})`);
	return Object.freeze({ kind: 'quickChat', providerId, sessionTypeId });
}

function createWorkspaceAutomationTarget(
	folderUri: URI,
	providerId: string | undefined,
	sessionTypeId: string | undefined,
	isolation: AutomationWorkspaceIsolation,
): AutomationTarget {
	return Object.freeze({
		kind: 'workspace',
		folderUri,
		...(providerId !== undefined ? { providerId } : {}),
		...(sessionTypeId !== undefined ? { sessionTypeId } : {}),
		isolation: normalizeAutomationWorkspaceIsolation(isolation),
	});
}

function isAutomationWorkspaceIsolation(value: AutomationWorkspaceIsolation | undefined): value is AutomationWorkspaceIsolation {
	consoleObservableLogger.debug(`>>> Entering isAutomationWorkspaceIsolation(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isAutomationWorkspaceIsolation(value=${value})`);
	return value?.kind === 'default'
		|| value?.kind === 'folder'
		|| (value?.kind === 'worktree' && typeof value.branch === 'string' && value.branch.length > 0);
}

function findActiveRun(runs: readonly IAutomationRun[], automationId: string): IAutomationRun | undefined {
	consoleObservableLogger.debug(`>>> Entering findActiveRun(runs=${runs},automationId=${automationId})`);
	consoleObservableLogger.debug(`<<< Exiting findActiveRun(runs=${runs},automationId=${automationId})`);
	return runs.find(run => run.automationId === automationId && (run.status === 'pending' || run.status === 'running'));
}

function trimRunsPerAutomation(runs: readonly IAutomationRun[], max: number): readonly IAutomationRun[] {
	const counts = new Map<string, number>();
	consoleObservableLogger.debug(`trimRunsPerAutomation(runs=${runs},max=${max}): counts → ${counts}`);
	const out: IAutomationRun[] = [];
	for (const run of runs) {
		consoleObservableLogger.debug(`>>> Entering trimRunsPerAutomation(runs=${runs},max=${max})`);
		const count = counts.get(run.automationId) ?? 0;
		if (count >= max) {
			consoleObservableLogger.debug(`trimRunsPerAutomation(runs=${runs},max=${max}): count → ${count}`);
			continue;
		}
		counts.set(run.automationId, count + 1);
		consoleObservableLogger.debug(`<<< Exiting trimRunsPerAutomation(runs=${runs},max=${max})`);
		out.push(run);
	}
	return out.length === runs.length ? runs : out;
}
