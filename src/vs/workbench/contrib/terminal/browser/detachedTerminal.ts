/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Delayer } from '../../../../base/common/async.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { OperatingSystem } from '../../../../base/common/platform.js';
import { MicrotaskDelay } from '../../../../base/common/symbols.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ITerminalCapabilityStore } from '../../../../platform/terminal/common/capabilities/capabilities.js';
import { TerminalCapabilityStore } from '../../../../platform/terminal/common/capabilities/terminalCapabilityStore.js';
import { IMergedEnvironmentVariableCollection } from '../../../../platform/terminal/common/environmentVariable.js';
import { ITerminalBackend } from '../../../../platform/terminal/common/terminal.js';
import { IDetachedTerminalInstance, IDetachedXTermOptions, IDetachedXtermTerminal, ITerminalContribution, IXtermAttachToElementOptions } from './terminal.js';
import { TerminalExtensionsRegistry } from './terminalExtensions.js';
import { TerminalWidgetManager } from './widgets/widgetManager.js';
import { XtermTerminal } from './xterm/xtermTerminal.js';
import { IEnvironmentVariableInfo } from '../common/environmentVariable.js';
import { ITerminalProcessInfo, ProcessState } from '../common/terminal.js';
import { Event } from '../../../../base/common/event.js';

export class DetachedTerminal extends Disposable implements IDetachedTerminalInstance {
	private readonly _widgets = this._register(new TerminalWidgetManager());
	public readonly capabilities: ITerminalCapabilityStore;
	private readonly _contributions: Map<string, ITerminalContribution> = new Map();
	private readonly _attachDisposables = this._register(new MutableDisposable<DisposableStore>());

	public domElement?: HTMLElement;

	public get xterm(): IDetachedXtermTerminal {
		return this._xterm;
	}
	public readonly onData: Event<string>;

	constructor(
		private readonly _xterm: XtermTerminal,
		options: IDetachedXTermOptions,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService})`);
		this.onData = this._xterm.raw.onData;
		const capabilities = options.capabilities ?? new TerminalCapabilityStore();
		consoleObservableLogger.debug(`constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService}): this.onData → ${this.onData}`);
		this._register(capabilities);
		this.capabilities = capabilities;
		this._register(_xterm);
		consoleObservableLogger.debug(`constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService}): this.capabilities → ${this.capabilities}`);

		// Initialize contributions
		const contributionDescs = TerminalExtensionsRegistry.getTerminalContributions();
		consoleObservableLogger.debug(`constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService}): contributionDescs → ${contributionDescs}`);
		for (const desc of contributionDescs) {
			if (this._contributions.has(desc.id)) {
				onUnexpectedError(new Error(`Cannot have two terminal contributions with the same id ${desc.id}`));
				continue;
			}
			if (desc.canRunInDetachedTerminals === false) {
				continue;
			}

			let contribution: ITerminalContribution;
			try {
				contribution = instantiationService.createInstance(desc.ctor, {
					instance: this,
					processManager: options.processInfo,
					widgetManager: this._widgets
				});
				this._contributions.set(desc.id, contribution);
				this._register(contribution);
			} catch (err) {
				consoleObservableLogger.error(`Exception in constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService}): ${(err as Error).message}`, err);
				onUnexpectedError(err);
			}
		}

		// xterm is already by the time DetachedTerminal is created, so trigger everything
		// on the next microtask, allowing the caller to do any extra initialization
		this._register(new Delayer(MicrotaskDelay)).trigger(() => {
			for (const contr of this._contributions.values()) {
				contr.xtermReady?.(this._xterm);
				consoleObservableLogger.debug(`<<< Exiting constructor(_xterm=${_xterm},options=${options},instantiationService=${instantiationService})`);
			}
		});
	}

	get selection(): string | undefined {
		return this._xterm && this.hasSelection() ? this._xterm.raw.getSelection() : undefined;
	}

	hasSelection(): boolean {
		consoleObservableLogger.debug('>>> Entering hasSelection()');
		consoleObservableLogger.debug('<<< Exiting hasSelection()');
		return this._xterm.hasSelection();
	}

	clearSelection(): void {
		consoleObservableLogger.debug('>>> Entering clearSelection()');
		this._xterm.clearSelection();
		consoleObservableLogger.debug('<<< Exiting clearSelection()');
	}

	focus(force?: boolean): void {
		if (force || !dom.getActiveWindow().getSelection()?.toString()) {
			consoleObservableLogger.debug(`>>> Entering focus(force=${force})`);
			this.xterm.focus();
			consoleObservableLogger.debug(`<<< Exiting focus(force=${force})`);
		}
	}

	attachToElement(container: HTMLElement, options?: Partial<IXtermAttachToElementOptions> | undefined): void {
		this.domElement = container;
		const screenElement = this._xterm.attachToElement(container, options);
		this._widgets.attachToElement(screenElement);
		consoleObservableLogger.debug(`attachToElement(container=${container},options=${options}): screenElement → ${screenElement}`);
		consoleObservableLogger.debug(`attachToElement(container=${container},options=${options}): this.domElement → ${this.domElement}`);

		const attachStore = new DisposableStore();
		consoleObservableLogger.debug(`attachToElement(container=${container},options=${options}): attachStore → ${attachStore}`);
		const scheduleFocus = () => {
			consoleObservableLogger.debug(`>>> Entering attachToElement(container=${container},options=${options})`);
			// Defer so scrollable containers can handle focus first; ensures textarea focus sticks
			consoleObservableLogger.debug('>>> Entering scheduleFocus()');
			setTimeout(() => this.focus(true), 0);
			consoleObservableLogger.debug(`<<< Exiting attachToElement(container=${container},options=${options})`);
			consoleObservableLogger.debug('<<< Exiting scheduleFocus()');
		};
		attachStore.add(dom.addDisposableListener(container, dom.EventType.MOUSE_DOWN, scheduleFocus));
		this._attachDisposables.value = attachStore;
	}

	forceScrollbarVisibility(): void {
		consoleObservableLogger.debug('>>> Entering forceScrollbarVisibility()');
		this.domElement?.classList.add('force-scrollbar');
		consoleObservableLogger.debug('<<< Exiting forceScrollbarVisibility()');
	}

	resetScrollbarVisibility(): void {
		consoleObservableLogger.debug('>>> Entering resetScrollbarVisibility()');
		this.domElement?.classList.remove('force-scrollbar');
		consoleObservableLogger.debug('<<< Exiting resetScrollbarVisibility()');
	}

	getContribution<T extends ITerminalContribution>(id: string): T | null {
		consoleObservableLogger.debug(`>>> Entering getContribution(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getContribution(id=${id})`);
		return this._contributions.get(id) as T | null;
	}
}

/**
 * Implements {@link ITerminalProcessInfo} for a detached terminal where most
 * properties are stubbed. Properties are mutable and can be updated by
 * the instantiator.
 */
export class DetachedProcessInfo extends Disposable implements ITerminalProcessInfo {
	processState = ProcessState.Running;
	ptyProcessReady = Promise.resolve();
	shellProcessId: number | undefined;
	remoteAuthority: string | undefined;
	os: OperatingSystem | undefined;
	userHome: string | undefined;
	initialCwd = '';
	environmentVariableInfo: IEnvironmentVariableInfo | undefined;
	persistentProcessId: number | undefined;
	shouldPersist = false;
	hasWrittenData = false;
	hasChildProcesses = false;
	backend: ITerminalBackend | undefined;
	capabilities: ITerminalCapabilityStore;
	shellIntegrationNonce = '';
	extEnvironmentVariableCollection: IMergedEnvironmentVariableCollection | undefined;

	constructor(initialValues: Partial<ITerminalProcessInfo>) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(initialValues=${initialValues})`);
		Object.assign(this, initialValues);
		this.capabilities = this._register(new TerminalCapabilityStore());
	}
}
