/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import Severity from '../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Extensions, IExtensionFeatureAccessData, IExtensionFeaturesManagementService, IExtensionFeaturesRegistry } from './extensionFeatures.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IStringDictionary } from '../../../../base/common/collections.js';
import { Mutable, isBoolean } from '../../../../base/common/types.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { localize } from '../../../../nls.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IStorageChangeEvent } from '../../../../base/parts/storage/common/storage.js';
import { distinct } from '../../../../base/common/arrays.js';
import { equals } from '../../../../base/common/objects.js';

interface IExtensionFeatureState {
	disabled?: boolean;
	accessData: Mutable<IExtensionFeatureAccessData>;
}

const FEATURES_STATE_KEY = 'extension.features.state';

class ExtensionFeaturesManagementService extends Disposable implements IExtensionFeaturesManagementService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeEnablement = this._register(new Emitter<{ extension: ExtensionIdentifier; featureId: string; enabled: boolean }>());
	readonly onDidChangeEnablement = this._onDidChangeEnablement.event;

	private readonly _onDidChangeAccessData = this._register(new Emitter<{ extension: ExtensionIdentifier; featureId: string; accessData: IExtensionFeatureAccessData }>());
	readonly onDidChangeAccessData = this._onDidChangeAccessData.event;

	private readonly registry: IExtensionFeaturesRegistry;
	private extensionFeaturesState = new Map<string, Map<string, IExtensionFeatureState>>();

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IDialogService private readonly dialogService: IDialogService,
		@IExtensionService private readonly extensionService: IExtensionService,
	) {
		super();
		this.registry = Registry.as<IExtensionFeaturesRegistry>(Extensions.ExtensionFeaturesRegistry);
		this.extensionFeaturesState = this.loadState();
		this.garbageCollectOldRequests();
		this._register(storageService.onDidChangeValue(StorageScope.PROFILE, FEATURES_STATE_KEY, this._store)(e => this.onDidStorageChange(e)));
	}

	isEnabled(extension: ExtensionIdentifier, featureId: string): boolean {
		const feature = this.registry.getExtensionFeature(featureId);
		consoleObservableLogger.debug(`isEnabled(extension=${extension},featureId=${featureId}): feature → ${feature}`);
		if (!feature) {
			consoleObservableLogger.debug(`>>> Entering isEnabled(extension=${extension},featureId=${featureId})`);
			consoleObservableLogger.debug(`<<< Exiting isEnabled(extension=${extension},featureId=${featureId})`);
			return false;
		}
		const isDisabled = this.getExtensionFeatureState(extension, featureId)?.disabled;
		consoleObservableLogger.debug(`isEnabled(extension=${extension},featureId=${featureId}): isDisabled → ${isDisabled}`);
		if (isBoolean(isDisabled)) {
			return !isDisabled;
		}
		const defaultExtensionAccess = feature.access.extensionsList?.[extension._lower];
		if (isBoolean(defaultExtensionAccess)) {
			return defaultExtensionAccess;
		}
		return !feature.access.requireUserConsent;
	}

	setEnablement(extension: ExtensionIdentifier, featureId: string, enabled: boolean): void {
		const feature = this.registry.getExtensionFeature(featureId);
		consoleObservableLogger.debug(`setEnablement(extension=${extension},featureId=${featureId},enabled=${enabled}): feature → ${feature}`);
		if (!feature) {
			consoleObservableLogger.debug(`>>> Entering setEnablement(extension=${extension},featureId=${featureId},enabled=${enabled})`);
			consoleObservableLogger.debug(`<<< Exiting setEnablement(extension=${extension},featureId=${featureId},enabled=${enabled})`);
			throw new Error(`No feature with id '${featureId}'`);
		}
		const featureState = this.getAndSetIfNotExistsExtensionFeatureState(extension, featureId);
		consoleObservableLogger.debug(`setEnablement(extension=${extension},featureId=${featureId},enabled=${enabled}): featureState → ${featureState}`);
		if (featureState.disabled !== !enabled) {
			featureState.disabled = !enabled;
			consoleObservableLogger.debug(`setEnablement(extension=${extension},featureId=${featureId},enabled=${enabled}): featureState.disabled → ${featureState.disabled}`);
			this._onDidChangeEnablement.fire({ extension, featureId, enabled });
			this.saveState();
		}
	}

	getEnablementData(featureId: string): { readonly extension: ExtensionIdentifier; readonly enabled: boolean }[] {
		const result: { readonly extension: ExtensionIdentifier; readonly enabled: boolean }[] = [];
		const feature = this.registry.getExtensionFeature(featureId);
		if (feature) {
			consoleObservableLogger.debug(`>>> Entering getEnablementData(featureId=${featureId})`);
			for (const [extension, featuresStateMap] of this.extensionFeaturesState) {
				const featureState = featuresStateMap.get(featureId);
				if (featureState?.disabled !== undefined) {
					result.push({ extension: new ExtensionIdentifier(extension), enabled: !featureState.disabled });
				}
			}
		}
		return result;
	}

	async getAccess(extension: ExtensionIdentifier, featureId: string, justification?: string): Promise<boolean> {
		const feature = this.registry.getExtensionFeature(featureId);
		consoleObservableLogger.debug(`getAccess(extension=${extension},featureId=${featureId},justification=${justification}): feature → ${feature}`);
		if (!feature) {
			consoleObservableLogger.debug(`>>> Entering getAccess(extension=${extension},featureId=${featureId},justification=${justification})`);
			consoleObservableLogger.debug(`<<< Exiting getAccess(extension=${extension},featureId=${featureId},justification=${justification})`);
			return false;
		}
		const featureState = this.getAndSetIfNotExistsExtensionFeatureState(extension, featureId);
		consoleObservableLogger.debug(`getAccess(extension=${extension},featureId=${featureId},justification=${justification}): featureState → ${featureState}`);
		if (featureState.disabled) {
			return false;
		}

		if (featureState.disabled === undefined) {
			let enabled = true;
			consoleObservableLogger.debug(`getAccess(extension=${extension},featureId=${featureId},justification=${justification}): enabled → ${enabled}`);
			if (feature.access.requireUserConsent) {
				const extensionDescription = this.extensionService.extensions.find(e => ExtensionIdentifier.equals(e.identifier, extension));
				const confirmationResult = await this.dialogService.confirm({
					title: localize('accessExtensionFeature', "Access '{0}' Feature", feature.label),
					message: localize('accessExtensionFeatureMessage', "'{0}' extension would like to access the '{1}' feature.", extensionDescription?.displayName ?? extension._lower, feature.label),
					detail: justification ?? feature.description,
					custom: true,
					primaryButton: localize('allow', "Allow"),
					cancelButton: localize('disallow', "Don't Allow"),
				});
				enabled = confirmationResult.confirmed;
				consoleObservableLogger.debug(`getAccess(extension=${extension},featureId=${featureId},justification=${justification}): extensionDescription → ${extensionDescription}`);
			}
			this.setEnablement(extension, featureId, enabled);
			if (!enabled) {
				return false;
			}
		}

		const accessTime = new Date();
		consoleObservableLogger.debug(`getAccess(extension=${extension},featureId=${featureId},justification=${justification}): accessTime → ${accessTime}`);
		featureState.accessData.current = {
			accessTimes: [accessTime].concat(featureState.accessData.current?.accessTimes ?? []),
			lastAccessed: accessTime,
			status: featureState.accessData.current?.status
		};
		featureState.accessData.accessTimes = (featureState.accessData.accessTimes ?? []).concat(accessTime);
		this.saveState();
		this._onDidChangeAccessData.fire({ extension, featureId, accessData: featureState.accessData });
		return true;
	}

	getAllAccessDataForExtension(extension: ExtensionIdentifier): Map<string, IExtensionFeatureAccessData> {
		const result = new Map<string, IExtensionFeatureAccessData>();
		consoleObservableLogger.debug(`getAllAccessDataForExtension(extension=${extension}): result → ${result}`);
		const extensionState = this.extensionFeaturesState.get(extension._lower);
		consoleObservableLogger.debug(`getAllAccessDataForExtension(extension=${extension}): extensionState → ${extensionState}`);
		if (extensionState) {
			consoleObservableLogger.debug(`>>> Entering getAllAccessDataForExtension(extension=${extension})`);
			for (const [featureId, featureState] of extensionState) {
				result.set(featureId, featureState.accessData);
			consoleObservableLogger.debug(`<<< Exiting getAllAccessDataForExtension(extension=${extension})`);
			}
		}
		return result;
	}

	getAccessData(extension: ExtensionIdentifier, featureId: string): IExtensionFeatureAccessData | undefined {
		const feature = this.registry.getExtensionFeature(featureId);
		consoleObservableLogger.debug(`getAccessData(extension=${extension},featureId=${featureId}): feature → ${feature}`);
		if (!feature) {
			consoleObservableLogger.debug(`>>> Entering getAccessData(extension=${extension},featureId=${featureId})`);
		consoleObservableLogger.debug(`<<< Exiting getAccessData(extension=${extension},featureId=${featureId})`);
			return;
		}
		return this.getExtensionFeatureState(extension, featureId)?.accessData;
	}

	setStatus(extension: ExtensionIdentifier, featureId: string, status: { readonly severity: Severity; readonly message: string } | undefined): void {
		const feature = this.registry.getExtensionFeature(featureId);
		consoleObservableLogger.debug(`setStatus(extension=${extension},featureId=${featureId},status=${status}): feature → ${feature}`);
		if (!feature) {
			consoleObservableLogger.debug(`>>> Entering setStatus(extension=${extension},featureId=${featureId},status=${status})`);
			throw new Error(`No feature with id '${featureId}'`);
		}
		const featureState = this.getAndSetIfNotExistsExtensionFeatureState(extension, featureId);
		featureState.accessData.current = {
			accessTimes: featureState.accessData.current?.accessTimes ?? [],
			lastAccessed: featureState.accessData.current?.lastAccessed ?? new Date(),
			status
		};
		this._onDidChangeAccessData.fire({ extension, featureId, accessData: this.getAccessData(extension, featureId)! });
		consoleObservableLogger.debug(`setStatus(extension=${extension},featureId=${featureId},status=${status}): featureState → ${featureState}`);
	}

	private getExtensionFeatureState(extension: ExtensionIdentifier, featureId: string): IExtensionFeatureState | undefined {
		consoleObservableLogger.debug(`>>> Entering getExtensionFeatureState(extension=${extension},featureId=${featureId})`);
		consoleObservableLogger.debug(`<<< Exiting getExtensionFeatureState(extension=${extension},featureId=${featureId})`);
		return this.extensionFeaturesState.get(extension._lower)?.get(featureId);
	}

	private getAndSetIfNotExistsExtensionFeatureState(extension: ExtensionIdentifier, featureId: string): Mutable<IExtensionFeatureState> {
		let extensionState = this.extensionFeaturesState.get(extension._lower);
		consoleObservableLogger.debug(`getAndSetIfNotExistsExtensionFeatureState(extension=${extension},featureId=${featureId}): extensionState → ${extensionState}`);
		if (!extensionState) {
			consoleObservableLogger.debug(`>>> Entering getAndSetIfNotExistsExtensionFeatureState(extension=${extension},featureId=${featureId})`);
			extensionState = new Map<string, IExtensionFeatureState>();
			consoleObservableLogger.debug(`<<< Exiting getAndSetIfNotExistsExtensionFeatureState(extension=${extension},featureId=${featureId})`);
			this.extensionFeaturesState.set(extension._lower, extensionState);
		}
		let featureState = extensionState.get(featureId);
		consoleObservableLogger.debug(`getAndSetIfNotExistsExtensionFeatureState(extension=${extension},featureId=${featureId}): featureState → ${featureState}`);
		if (!featureState) {
			featureState = { accessData: { accessTimes: [] } };
			extensionState.set(featureId, featureState);
		}
		return featureState;
	}

	private onDidStorageChange(e: IStorageChangeEvent): void {
		if (e.external) {
			consoleObservableLogger.debug(`>>> Entering onDidStorageChange(e=${e})`);
			const oldState = this.extensionFeaturesState;
			this.extensionFeaturesState = this.loadState();
			for (const extensionId of distinct([...oldState.keys(), ...this.extensionFeaturesState.keys()])) {
				const extension = new ExtensionIdentifier(extensionId);
				consoleObservableLogger.debug(`onDidStorageChange(e=${e}): extension → ${extension}`);
				const oldExtensionFeaturesState = oldState.get(extensionId);
				consoleObservableLogger.debug(`onDidStorageChange(e=${e}): oldExtensionFeaturesState → ${oldExtensionFeaturesState}`);
				const newExtensionFeaturesState = this.extensionFeaturesState.get(extensionId);
				consoleObservableLogger.debug(`onDidStorageChange(e=${e}): newExtensionFeaturesState → ${newExtensionFeaturesState}`);
				for (const featureId of distinct([...oldExtensionFeaturesState?.keys() ?? [], ...newExtensionFeaturesState?.keys() ?? []])) {
					const isEnabled = this.isEnabled(extension, featureId);
					const wasEnabled = !oldExtensionFeaturesState?.get(featureId)?.disabled;
					consoleObservableLogger.debug(`onDidStorageChange(e=${e}): wasEnabled → ${wasEnabled}`);
					if (isEnabled !== wasEnabled) {
						this._onDidChangeEnablement.fire({ extension, featureId, enabled: isEnabled });
					}
					const newAccessData = this.getAccessData(extension, featureId);
					consoleObservableLogger.debug(`onDidStorageChange(e=${e}): newAccessData → ${newAccessData}`);
					const oldAccessData = oldExtensionFeaturesState?.get(featureId)?.accessData;
					consoleObservableLogger.debug(`onDidStorageChange(e=${e}): oldAccessData → ${oldAccessData}`);
					if (!equals(newAccessData, oldAccessData)) {
						this._onDidChangeAccessData.fire({ extension, featureId, accessData: newAccessData ?? { accessTimes: [] } });
						consoleObservableLogger.debug(`<<< Exiting onDidStorageChange(e=${e})`);
					}
				}
			}
		}
	}

	private loadState(): Map<string, Map<string, IExtensionFeatureState>> {
		let data: IStringDictionary<IStringDictionary<{ disabled?: boolean; accessTimes?: number[] }>> = {};
		const raw = this.storageService.get(FEATURES_STATE_KEY, StorageScope.PROFILE, '{}');
		consoleObservableLogger.debug(`loadState(): raw → ${raw}`);
		try {
			data = JSON.parse(raw);
		} catch (e) {
			consoleObservableLogger.debug('>>> Entering loadState()'); const _start = Date.now();
			// ignore
			consoleObservableLogger.error('Exception in loadState():', (e as Error).message, e);
		}
		const result = new Map<string, Map<string, IExtensionFeatureState>>();
		for (const extensionId in data) {
			const extensionFeatureState = new Map<string, IExtensionFeatureState>();
			consoleObservableLogger.debug(`loadState(): extensionFeatureState → ${extensionFeatureState}`);
			const extensionFeatures = data[extensionId];
			for (const featureId in extensionFeatures) {
				const extensionFeature = extensionFeatures[featureId];
				extensionFeatureState.set(featureId, {
					disabled: extensionFeature.disabled,
					accessData: {
						accessTimes: (extensionFeature.accessTimes ?? []).map(time => new Date(time)),
					}
				});
			}
			result.set(extensionId.toLowerCase(), extensionFeatureState);
		}
		consoleObservableLogger.debug(`loadState(): result → ${result}`);
		return result;
	}

	private saveState(): void {
		const data: IStringDictionary<IStringDictionary<{ disabled?: boolean; accessTimes: number[] }>> = {};
		this.extensionFeaturesState.forEach((extensionState, extensionId) => {
			consoleObservableLogger.debug('>>> Entering saveState()');
			const extensionFeatures: IStringDictionary<{ disabled?: boolean; accessTimes: number[] }> = {};
			extensionState.forEach((featureState, featureId) => {
				extensionFeatures[featureId] = {
					disabled: featureState.disabled,
					accessTimes: featureState.accessData.accessTimes.map(time => time.getTime()),
				};
			});
			consoleObservableLogger.debug('<<< Exiting saveState()');
			data[extensionId] = extensionFeatures;
		});
		this.storageService.store(FEATURES_STATE_KEY, JSON.stringify(data), StorageScope.PROFILE, StorageTarget.USER);
	}

	private garbageCollectOldRequests(): void {
		const now = new Date();
		consoleObservableLogger.debug(`garbageCollectOldRequests(): now → ${now}`);
		const thirtyDaysAgo = new Date(now.setDate(now.getDate() - 30));
		consoleObservableLogger.debug(`garbageCollectOldRequests(): thirtyDaysAgo → ${thirtyDaysAgo}`);
		let modified = false;
		consoleObservableLogger.debug(`garbageCollectOldRequests(): modified → ${modified}`);

		for (const [, featuresStateMap] of this.extensionFeaturesState) {
			consoleObservableLogger.debug('>>> Entering garbageCollectOldRequests()');
			for (const [, featureState] of featuresStateMap) {
				const originalLength = featureState.accessData.accessTimes.length;
				featureState.accessData.accessTimes = featureState.accessData.accessTimes.filter(accessTime => accessTime > thirtyDaysAgo);
				if (featureState.accessData.accessTimes.length !== originalLength) {
					modified = true;
				}
			consoleObservableLogger.debug('<<< Exiting garbageCollectOldRequests()');
			}
		}

		if (modified) {
			this.saveState();
		}
	}
}

registerSingleton(IExtensionFeaturesManagementService, ExtensionFeaturesManagementService, InstantiationType.Delayed);
