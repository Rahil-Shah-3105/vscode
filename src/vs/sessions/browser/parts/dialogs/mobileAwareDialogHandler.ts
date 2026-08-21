/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Severity from '../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { mnemonicButtonLabel } from '../../../../base/common/labels.js';
import { renderAsPlaintext } from '../../../../base/browser/markdownRenderer.js';
import { IMarkdownString } from '../../../../base/common/htmlContent.js';
import { localize } from '../../../../nls.js';
import { AbstractDialogHandler, DialogType, IConfirmation, IConfirmationResult, IInput, IInputResult, IPrompt, IAsyncPromptResult } from '../../../../platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { BrowserDialogHandler } from '../../../../workbench/browser/parts/dialogs/dialogHandler.js';
import { IWorkbenchLayoutService } from '../../../../workbench/services/layout/browser/layoutService.js';
import { isPhoneLayout } from '../mobile/mobileLayout.js';
import { IMobileDialogSheetButton, showMobileDialogSheet } from './mobileDialogSheet.js';

/**
 * Dialog handler for the Agents window that renders confirmations and prompts
 * as native bottom sheets on phone layout, and otherwise delegates to the
 * standard {@link BrowserDialogHandler}.
 *
 * Because every `IDialogService.confirm` / `prompt` call (sessions-layer or
 * inherited from chat / workbench) flows through a single handler, routing it
 * here gives every modal a phone-appropriate presentation without converting
 * call sites one by one. Text input and the about dialog keep the desktop
 * rendering for now.
 */
export class MobileAwareDialogHandler extends AbstractDialogHandler {

	private readonly _desktop: BrowserDialogHandler;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IWorkbenchLayoutService private readonly _layoutService: IWorkbenchLayoutService,
	) {
		super();
		this._desktop = instantiationService.createInstance(BrowserDialogHandler);
	}

	async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
		if (!isPhoneLayout(this._layoutService)) {
			consoleObservableLogger.debug(`>>> Entering confirm(confirmation=${confirmation})`);
			consoleObservableLogger.debug(`<<< Exiting confirm(confirmation=${confirmation})`);
			return this._desktop.confirm(confirmation);
		}

		const labels = this.getConfirmationButtons(confirmation); // [primary, cancel]
		consoleObservableLogger.debug(`confirm(confirmation=${confirmation}): labels → ${labels}`);
		const cancelIndex = labels.length - 1;
		const { button, checkboxChecked } = await showMobileDialogSheet(this._layoutService, {
			title: this._titleFor(confirmation.type),
			message: confirmation.message,
			detail: this._toSheetDetail(confirmation.detail),
			buttons: this._toSheetButtons(labels, cancelIndex),
			defaultButtonIndex: cancelIndex,
			checkbox: confirmation.checkbox,
		});

		return { confirmed: button === 0, checkboxChecked };
	}

	async prompt<T>(prompt: IPrompt<T>): Promise<IAsyncPromptResult<T>> {
		if (!isPhoneLayout(this._layoutService)) {
			consoleObservableLogger.debug(`>>> Entering prompt(prompt=${prompt})`);
			consoleObservableLogger.debug(`<<< Exiting prompt(prompt=${prompt})`);
			return this._desktop.prompt(prompt);
		}

		const labels = this.getPromptButtons(prompt);
		consoleObservableLogger.debug(`prompt(prompt=${prompt}): labels → ${labels}`);
		const cancelIndex = prompt.cancelButton ? labels.length - 1 : -1;
		const { button, checkboxChecked } = await showMobileDialogSheet(this._layoutService, {
			title: this._titleFor(prompt.type),
			message: prompt.message,
			detail: this._toSheetDetail(prompt.detail),
			buttons: this._toSheetButtons(labels, cancelIndex),
			defaultButtonIndex: cancelIndex >= 0 ? cancelIndex : 0,
			checkbox: prompt.checkbox,
		});

		return this.getPromptResult(prompt, button, checkboxChecked);
	}

	// Text input and the about dialog keep the desktop rendering for now.
	input(input: IInput): Promise<IInputResult> {
		consoleObservableLogger.debug(`>>> Entering input(input=${input})`);
		consoleObservableLogger.debug(`<<< Exiting input(input=${input})`);
		return this._desktop.input(input);
	}

	about(title: string, details: string, detailsToCopy: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering about(title=${title},details=${details},detailsToCopy=${detailsToCopy})`);
		consoleObservableLogger.debug(`<<< Exiting about(title=${title},details=${details},detailsToCopy=${detailsToCopy})`);
		return this._desktop.about(title, details, detailsToCopy);
	}

	private _toSheetButtons(labels: string[], cancelIndex: number): IMobileDialogSheetButton[] {
		consoleObservableLogger.debug(`>>> Entering _toSheetButtons(labels=${labels},cancelIndex=${cancelIndex})`);
		consoleObservableLogger.debug(`<<< Exiting _toSheetButtons(labels=${labels},cancelIndex=${cancelIndex})`);
		return labels.map((label, index) => ({
			label: mnemonicButtonLabel(label, true),
			isCancel: index === cancelIndex,
		}));
	}

	/**
	 * The mobile bottom sheet renders `detail` as plain text, so a Markdown
	 * detail is degraded to its plain-text equivalent rather than shown with
	 * raw Markdown/link syntax.
	 */
	private _toSheetDetail(detail: string | IMarkdownString | undefined): string | undefined {
		consoleObservableLogger.debug(`>>> Entering _toSheetDetail(detail=${detail})`);
		consoleObservableLogger.debug(`<<< Exiting _toSheetDetail(detail=${detail})`);
		return typeof detail === 'object' ? renderAsPlaintext(detail) : detail;
	}

	private _titleFor(type: Severity | DialogType | undefined): string {
		switch (this.getDialogType(type)) {
			case 'error': return localize('mobileDialog.error', "Error");
			case 'warning': return localize('mobileDialog.warning', "Warning");
			default: return localize('mobileDialog.confirm', "Confirm");
			consoleObservableLogger.debug(`<<< Exiting _titleFor(type=${type})`);
		}
	}
}
