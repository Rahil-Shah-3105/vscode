/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/agentGlobalConfigurationSettings.css';
import * as DOM from '../../../../../base/browser/dom.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { SelectBox } from '../../../../../base/browser/ui/selectBox/selectBox.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { autorun, type IObservable } from '../../../../../base/common/observable.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { readAgentCustomizationSettings, type IAgentCustomizationSettingsDescriptor } from '../../../../../platform/agentHost/common/agentCustomizationSettings.js';
import type { ConfigPropertySchema, RootState } from '../../../../../platform/agentHost/common/state/protocol/state.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { Link } from '../../../../../platform/opener/browser/link.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { defaultButtonStyles, defaultSelectBoxStyles } from '../../../../../platform/theme/browser/defaultStyles.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';

export interface IAgentGlobalConfigurationSettingsTarget {
	readonly onDidChange: (listener: () => void) => { dispose(): void };
	getState(): RootState | undefined;
	setValue(key: string, value: unknown): Promise<void>;
	mapResource(uri: URI): URI;
}

export class AHPAgentSettingsWidget extends Disposable {
	private readonly renderDisposables = this._register(new DisposableStore());
	private readonly targetListener = this._register(new MutableDisposable());
	private readonly container: HTMLElement;
	private target: IAgentGlobalConfigurationSettingsTarget | undefined;
	private focusTarget: (() => void) | undefined;

	constructor(parent: HTMLElement, private readonly agentProvider: string, target: IObservable<IAgentGlobalConfigurationSettingsTarget | undefined>,
		@IContextViewService private readonly contextViewService: IContextViewService,
		@INotificationService private readonly notificationService: INotificationService,
		@IEditorService private readonly editorService: IEditorService,
		@IHoverService private readonly hoverService: IHoverService,
		@IOpenerService private readonly openerService: IOpenerService,
	) {
		super();
		this.container = DOM.append(parent, DOM.$('.agent-global-configuration-settings'));
		this._register(autorun(reader => this.connect(target.read(reader))));
	}

	layout(): void { this.container.classList.toggle('narrow', this.container.clientWidth < 560); }
	focus(): void { this.focusTarget?.(); }

	private connect(target: IAgentGlobalConfigurationSettingsTarget | undefined): void {
		consoleObservableLogger.debug(`>>> Entering connect(target=${target})`);
		if (this.target === target && target) { return; }
		this.target = target;
		this.targetListener.value = target?.onDidChange(() => this.render());
		consoleObservableLogger.debug(`connect(target=${target}): this.target → ${this.target}`);
		this.render();
	}

	private render(): void {
		this.renderDisposables.clear();
		DOM.clearNode(this.container);
		this.focusTarget = undefined;
		const state = this.target?.getState();
		consoleObservableLogger.debug(`render(): this.focusTarget → ${this.focusTarget}`);
		consoleObservableLogger.debug('>>> Entering render()');
		const descriptor = readAgentCustomizationSettings(state, this.agentProvider);
		consoleObservableLogger.debug(`render(): descriptor → ${descriptor}`);
		if (!state?.config || !descriptor) {
			DOM.append(this.container, DOM.$('.agent-global-configuration-settings-status')).textContent = localize('agentSettings.unavailable', "These harness settings are not available from the connected agent host.");
			return;
		}
		const content = DOM.append(this.container, DOM.$('.agent-global-configuration-settings-content'));
		consoleObservableLogger.debug(`render(): content → ${content}`);
		DOM.append(content, DOM.$('h1')).textContent = descriptor.title;
		DOM.append(content, DOM.$('p.agent-global-configuration-settings-intro')).textContent = descriptor.description;
		for (const group of new Set(descriptor.settings.map(setting => setting.group))) {
			const section = DOM.append(content, DOM.$('.agent-global-configuration-settings-section'));
			DOM.append(section, DOM.$('h2')).textContent = group;
			const card = DOM.append(section, DOM.$('.agent-global-configuration-settings-card'));
			for (const setting of descriptor.settings.filter(setting => setting.group === group)) {
				const schema = state.config.schema.properties[setting.key];
				if (schema) { this.renderSetting(card, descriptor, setting.key, setting.kind, setting.saveLabel, schema, state.config.values[setting.key]); }
			}
		}
		this.renderConfigurationFile(content, descriptor);
		consoleObservableLogger.debug('<<< Exiting render()');
	}

	private renderSetting(parent: HTMLElement, _descriptor: IAgentCustomizationSettingsDescriptor, key: string, kind: 'multiline' | undefined, saveLabel: string | undefined, schema: ConfigPropertySchema, value: unknown): void {
		const row = DOM.append(parent, DOM.$('.agent-global-configuration-settings-row'));
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): row → ${row}`);
		const labels = DOM.append(row, DOM.$('.agent-global-configuration-settings-labels'));
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): labels → ${labels}`);
		DOM.append(labels, DOM.$('.agent-global-configuration-settings-label')).textContent = schema.title;
		if (schema.description) { DOM.append(labels, DOM.$('.agent-global-configuration-settings-description')).textContent = schema.description; }
		if (kind === 'multiline') {
			consoleObservableLogger.debug(`>>> Entering renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value})`);
			row.classList.add('agent-global-configuration-settings-text-row');
			const input = DOM.append(row, DOM.$('textarea.agent-global-configuration-settings-text')) as HTMLTextAreaElement;
			consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): input → ${input}`);
			input.ariaLabel = schema.title;
			input.value = typeof value === 'string' ? value : '';
			consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): input.ariaLabel → ${input.ariaLabel}`);
			this.focusTarget ??= () => input.focus();
			const actions = DOM.append(row, DOM.$('.agent-global-configuration-settings-actions'));
			consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): actions → ${actions}`);
			const button = this.renderDisposables.add(new Button(actions, { ...defaultButtonStyles, secondary: true }));
			consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): button → ${button}`);
			button.label = saveLabel ?? localize('agentSettings.save', "Save");
			this.renderDisposables.add(button.onDidClick(() => void this.save(key, input.value.trim())));
			consoleObservableLogger.debug(`<<< Exiting renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value})`);
			return;
		}
		const options = schema.enum?.map((option, index) => ({ text: schema.enumLabels?.[index] ?? String(option) })) ?? [];
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): options → ${options}`);
		const selected = Math.max(0, schema.enum?.findIndex(option => option === value) ?? 0);
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): selected → ${selected}`);
		const selectContainer = DOM.append(row, DOM.$('.agent-global-configuration-settings-select'));
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): selectContainer → ${selectContainer}`);
		const select = this.renderDisposables.add(new SelectBox(options, selected, this.contextViewService, { ...defaultSelectBoxStyles }, { ariaLabel: schema.title }));
		consoleObservableLogger.debug(`renderSetting(parent=${parent},_descriptor=${_descriptor},key=${key},kind=${kind},saveLabel=${saveLabel},schema=${schema},value=${value}): select → ${select}`);
		select.render(selectContainer);
		this.focusTarget ??= () => select.focus();
		this.renderDisposables.add(select.onDidSelect(event => void this.save(key, schema.enum?.[event.index])));
	}

	private async save(key: string, value: unknown): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering save(key=${key},value=${value})`);
		try { await this.target?.setValue(key, value); } catch (error) { this.notificationService.error(error); }
		consoleObservableLogger.error(`Exception in save(key=${key},value=${value}): ${(error as Error).message}`, error);
	}

	private renderConfigurationFile(parent: HTMLElement, descriptor: IAgentCustomizationSettingsDescriptor): void {
		consoleObservableLogger.debug(`>>> Entering renderConfigurationFile(parent=${parent},descriptor=${descriptor})`);
		const file = descriptor.configurationFile;
		if (!file) { return; }
		const section = DOM.append(parent, DOM.$('.agent-global-configuration-settings-section'));
		consoleObservableLogger.debug(`renderConfigurationFile(parent=${parent},descriptor=${descriptor}): section → ${section}`);
		DOM.append(section, DOM.$('h2')).textContent = file.title;
		DOM.append(section, DOM.$('p.agent-global-configuration-settings-section-description')).textContent = file.description;
		if (file.documentationUrl && file.documentationLabel) { this.renderDisposables.add(new Link(section, { label: file.documentationLabel, href: file.documentationUrl }, {}, this.hoverService, this.openerService)); }
		const button = this.renderDisposables.add(new Button(section, { ...defaultButtonStyles, secondary: true }));
		consoleObservableLogger.debug(`renderConfigurationFile(parent=${parent},descriptor=${descriptor}): button → ${button}`);
		button.label = file.openLabel;
		this.renderDisposables.add(button.onDidClick(() => this.editorService.openEditor({ resource: this.target?.mapResource(URI.parse(file.resource)) ?? URI.parse(file.resource), options: { pinned: true } })));
		consoleObservableLogger.debug(`<<< Exiting renderConfigurationFile(parent=${parent},descriptor=${descriptor})`);
	}
}
