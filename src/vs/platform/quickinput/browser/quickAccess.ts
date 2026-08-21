consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '../../../base/common/async.js';
import { CancellationTokenSource } from '../../../base/common/cancellation.js';
import { Event } from '../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, isDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { IContextKeyService } from '../../contextkey/common/contextkey.js';
import { IInstantiationService } from '../../instantiation/common/instantiation.js';
import { DefaultQuickAccessFilterValue, Extensions, IQuickAccessController, IQuickAccessOptions, IQuickAccessProvider, IQuickAccessProviderDescriptor, IQuickAccessRegistry } from '../common/quickAccess.js';
import { IQuickInputService, IQuickPick, IQuickPickItem, ItemActivation } from '../common/quickInput.js';
import { Registry } from '../../registry/common/platform.js';

export class QuickAccessController extends Disposable implements IQuickAccessController {

	private readonly registry = Registry.as<IQuickAccessRegistry>(Extensions.Quickaccess);
	private readonly mapProviderToDescriptor = new Map<IQuickAccessProviderDescriptor, IQuickAccessProvider>();

	private readonly lastAcceptedPickerValues = new Map<IQuickAccessProviderDescriptor, string>();

	private visibleQuickAccess: {
		readonly picker: IQuickPick<IQuickPickItem, { useSeparators: true }>;
		readonly descriptor: IQuickAccessProviderDescriptor | undefined;
		readonly value: string;
	} | undefined = undefined;

	constructor(
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService
	) {
		super();
		this._register(toDisposable(() => {
			for (const provider of this.mapProviderToDescriptor.values()) {
				if (isDisposable(provider)) {
					provider.dispose();
				}
			}

			this.visibleQuickAccess?.picker.dispose();
		}));
	}

	pick(value = '', options?: IQuickAccessOptions): Promise<IQuickPickItem[] | undefined> {
		consoleObservableLogger.debug(`>>> Entering pick(value=${value},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting pick(value=${value},options=${options})`);
		return this.doShowOrPick(value, true, options);
	}

	show(value = '', options?: IQuickAccessOptions): void {
		consoleObservableLogger.debug(`>>> Entering show(value=${value},options=${options})`);
		this.doShowOrPick(value, false, options);
		consoleObservableLogger.debug(`<<< Exiting show(value=${value},options=${options})`);
	}

	private doShowOrPick(value: string, pick: true, options?: IQuickAccessOptions): Promise<IQuickPickItem[] | undefined>;
	private doShowOrPick(value: string, pick: false, options?: IQuickAccessOptions): void;
	private doShowOrPick(value: string, pick: boolean, options?: IQuickAccessOptions): Promise<IQuickPickItem[] | undefined> | void {

		// Find provider for the value to show
		const [provider, descriptor] = this.getOrInstantiateProvider(value, options?.enabledProviderPrefixes);

		// Return early if quick access is already showing on that same prefix
		const visibleQuickAccess = this.visibleQuickAccess;
		const visibleDescriptor = visibleQuickAccess?.descriptor;
		if (visibleQuickAccess && descriptor && visibleDescriptor === descriptor) {
		consoleObservableLogger.debug(`>>> Entering doShowOrPick(value=${value},pick=${pick},options=${options})`);

			// Apply value only if it is more specific than the prefix
			// from the provider and we are not instructed to preserve
			if (value !== descriptor.prefix && !options?.preserveValue) {
				visibleQuickAccess.picker.value = value;
			}

			// Always adjust selection
			this.adjustValueSelection(visibleQuickAccess.picker, descriptor, options);

			return;
		}

		// Rewrite the filter value based on certain rules unless disabled
		if (descriptor && !options?.preserveValue) {
			let newValue: string | undefined = undefined;

			// If we have a visible provider with a value, take it's filter value but
			// rewrite to new provider prefix in case they differ
			if (visibleQuickAccess && visibleDescriptor && visibleDescriptor !== descriptor) {
				const newValueCandidateWithoutPrefix = visibleQuickAccess.value.substr(visibleDescriptor.prefix.length);
				consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): newValueCandidateWithoutPrefix → ${newValueCandidateWithoutPrefix}`);
				if (newValueCandidateWithoutPrefix) {
					newValue = `${descriptor.prefix}${newValueCandidateWithoutPrefix}`;
				}
			}

			// Otherwise, take a default value as instructed
			if (!newValue) {
				const defaultFilterValue = provider?.defaultFilterValue;
				if (defaultFilterValue === DefaultQuickAccessFilterValue.LAST) {
					newValue = this.lastAcceptedPickerValues.get(descriptor);
				} else if (typeof defaultFilterValue === 'string') {
					newValue = `${descriptor.prefix}${defaultFilterValue}`;
				}
			}

			if (typeof newValue === 'string') {
				value = newValue;
			}
		}

		// Store the existing selection if there was one.
		const visibleSelection = visibleQuickAccess?.picker?.valueSelection;
		const visibleValue = visibleQuickAccess?.picker?.value;

		// Create a picker for the provider to use with the initial value
		// and adjust the filtering to exclude the prefix from filtering
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): disposables → ${disposables}`);
		const picker = disposables.add(this.quickInputService.createQuickPick({ useSeparators: true }));
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker → ${picker}`);
		picker.value = value;
		this.adjustValueSelection(picker, descriptor, options);
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.value → ${picker.value}`);
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.placeholder → ${picker.placeholder}`);
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.quickNavigate → ${picker.quickNavigate}`);
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.hideInput → ${picker.hideInput}`);
		picker.placeholder = options?.placeholder ?? descriptor?.placeholder;
		picker.quickNavigate = options?.quickNavigateConfiguration;
		picker.hideInput = !!picker.quickNavigate && !visibleQuickAccess; // only hide input if there was no picker opened already
		if (typeof options?.itemActivation === 'number' || options?.quickNavigateConfiguration) {
			picker.itemActivation = options?.itemActivation ?? ItemActivation.SECOND /* quick nav is always second */;
			consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.itemActivation → ${picker.itemActivation}`);
		}
		picker.contextKey = descriptor?.contextKey;
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.contextKey → ${picker.contextKey}`);
		picker.filterValue = (value: string) => value.substring(descriptor ? descriptor.prefix.length : 0);

		// Pick mode: setup a promise that can be resolved
		// with the selected items and prevent execution
		let pickPromise: DeferredPromise<IQuickPickItem[]> | undefined = undefined;
		if (pick) {
			pickPromise = new DeferredPromise<IQuickPickItem[]>();
			disposables.add(Event.once(picker.onWillAccept)(e => {
				e.veto();
				picker.hide();
			}));
		}

		// Register listeners
		disposables.add(this.registerPickerListeners(picker, provider, descriptor, value, options));

		// Ask provider to fill the picker as needed if we have one
		// and pass over a cancellation token that will indicate when
		// the picker is hiding without a pick being made.
		const cts = disposables.add(new CancellationTokenSource());
		consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): cts → ${cts}`);
		if (provider) {
			disposables.add(provider.provide(picker, cts.token, options?.providerOptions));
		}

		// Finally, trigger disposal and cancellation when the picker
		// hides depending on items selected or not.
		Event.once(picker.onDidHide)(() => {
			if (picker.selectedItems.length === 0) {
				cts.cancel();
			}

			// Start to dispose once picker hides
			disposables.dispose();

			// Resolve pick promise with selected items
			pickPromise?.complete(picker.selectedItems.slice(0));
		});

		// Finally, show the picker. This is important because a provider
		// may not call this and then our disposables would leak that rely
		// on the onDidHide event.
		picker.show();

		// If the previous picker had a selection and the value is unchanged, we should set that in the new picker.
		if (visibleSelection && visibleValue === value) {
			picker.valueSelection = visibleSelection;
			consoleObservableLogger.debug(`doShowOrPick(value=${value},pick=${pick},options=${options}): picker.valueSelection → ${picker.valueSelection}`);
		}

		// Pick mode: return with promise
		if (pick) {
			consoleObservableLogger.debug(`<<< Exiting doShowOrPick(value=${value},pick=${pick},options=${options})`);
			return pickPromise?.p;
		}
	}

	private adjustValueSelection(picker: IQuickPick<IQuickPickItem, { useSeparators: true }>, descriptor?: IQuickAccessProviderDescriptor, options?: IQuickAccessOptions): void {
		let valueSelection: [number, number];

		// Preserve: just always put the cursor at the end
		if (options?.preserveValue) {
			consoleObservableLogger.debug(`>>> Entering adjustValueSelection(picker=${picker},descriptor=${descriptor},options=${options})`);
			valueSelection = [picker.value.length, picker.value.length];
		}

		// Otherwise: select the value up until the prefix
		else {
			valueSelection = [descriptor?.prefix.length ?? 0, picker.value.length];
		}

		picker.valueSelection = valueSelection;
		consoleObservableLogger.debug(`adjustValueSelection(picker=${picker},descriptor=${descriptor},options=${options}): picker.valueSelection → ${picker.valueSelection}`);
	}

	private registerPickerListeners(
		picker: IQuickPick<IQuickPickItem, { useSeparators: true }>,
		provider: IQuickAccessProvider | undefined,
		descriptor: IQuickAccessProviderDescriptor | undefined,
		value: string,
		options?: IQuickAccessOptions
	): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`registerPickerListeners(picker=${picker},provider=${provider},descriptor=${descriptor},value=${value},options=${options}): disposables → ${disposables}`);

		// Remember as last visible picker and clean up once picker get's disposed
		const visibleQuickAccess = this.visibleQuickAccess = { picker, descriptor, value };
		consoleObservableLogger.debug(`registerPickerListeners(picker=${picker},provider=${provider},descriptor=${descriptor},value=${value},options=${options}): visibleQuickAccess → ${visibleQuickAccess}`);
		disposables.add(toDisposable(() => {
			consoleObservableLogger.debug(`>>> Entering registerPickerListeners(picker=${picker},provider=${provider},descriptor=${descriptor},value=${value},options=${options})`);
			if (visibleQuickAccess === this.visibleQuickAccess) {
				this.visibleQuickAccess = undefined;
			consoleObservableLogger.debug(`<<< Exiting registerPickerListeners(picker=${picker},provider=${provider},descriptor=${descriptor},value=${value},options=${options})`);
			}
		}));

		consoleObservableLogger.debug(`registerPickerListeners(picker=${picker},provider=${provider},descriptor=${descriptor},value=${value},options=${options}): this.visibleQuickAccess → ${this.visibleQuickAccess}`);
		// Whenever the value changes, check if the provider has
		// changed and if so - re-create the picker from the beginning
		disposables.add(picker.onDidChangeValue(value => {
			const [providerForValue] = this.getOrInstantiateProvider(value, options?.enabledProviderPrefixes);
			if (providerForValue !== provider) {
				this.show(value, {
					enabledProviderPrefixes: options?.enabledProviderPrefixes,
					// do not rewrite value from user typing!
					preserveValue: true,
					// persist the value of the providerOptions from the original showing
					providerOptions: options?.providerOptions
				});
			} else {
				visibleQuickAccess.value = value; // remember the value in our visible one
			}
		}));

		// Remember picker input for future use when accepting
		if (descriptor) {
			disposables.add(picker.onDidAccept(() => {
				this.lastAcceptedPickerValues.set(descriptor, picker.value);
			}));
		}

		return disposables;
	}

	private getOrInstantiateProvider(value: string, enabledProviderPrefixes?: string[]): [IQuickAccessProvider | undefined, IQuickAccessProviderDescriptor | undefined] {
		const providerDescriptor = this.registry.getQuickAccessProvider(value, this.contextKeyService);
		consoleObservableLogger.debug(`getOrInstantiateProvider(value=${value},enabledProviderPrefixes=${enabledProviderPrefixes}): providerDescriptor → ${providerDescriptor}`);
		if (!providerDescriptor || enabledProviderPrefixes && !enabledProviderPrefixes?.includes(providerDescriptor.prefix)) {
			consoleObservableLogger.debug(`>>> Entering getOrInstantiateProvider(value=${value},enabledProviderPrefixes=${enabledProviderPrefixes})`);
			consoleObservableLogger.debug(`<<< Exiting getOrInstantiateProvider(value=${value},enabledProviderPrefixes=${enabledProviderPrefixes})`);
			return [undefined, undefined];
		}

		let provider = this.mapProviderToDescriptor.get(providerDescriptor);
		consoleObservableLogger.debug(`getOrInstantiateProvider(value=${value},enabledProviderPrefixes=${enabledProviderPrefixes}): provider → ${provider}`);
		if (!provider) {
			provider = this.instantiationService.createInstance(providerDescriptor.ctor);
			this.mapProviderToDescriptor.set(providerDescriptor, provider);
		}

		return [provider, providerDescriptor];
	}
}
