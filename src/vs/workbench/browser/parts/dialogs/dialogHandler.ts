/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IConfirmation, IConfirmationResult, IInputResult, ICheckbox, IInputElement, ICustomDialogOptions, IInput, AbstractDialogHandler, DialogType, IPrompt, IAsyncPromptResult } from '../../../../platform/dialogs/common/dialogs.js';
import { IMarkdownString } from '../../../../base/common/htmlContent.js';
import { ILayoutService } from '../../../../platform/layout/browser/layoutService.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import Severity from '../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Dialog, DialogContentsAlignment, IDialogResult } from '../../../../base/browser/ui/dialog/dialog.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IMarkdownRendererService, openLinkFromMarkdown } from '../../../../platform/markdown/browser/markdownRenderer.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { createWorkbenchDialogOptions } from './dialog.js';
import { IHostService } from '../../../services/host/browser/host.js';

export class BrowserDialogHandler extends AbstractDialogHandler {

	private static readonly ALLOWABLE_COMMANDS = new Set([
		'copy',
		'cut',
		'editor.action.selectAll',
		'editor.action.clipboardCopyAction',
		'editor.action.clipboardCutAction',
		'editor.action.clipboardPasteAction'
	]);

	constructor(
		@ILogService private readonly logService: ILogService,
		@ILayoutService private readonly layoutService: ILayoutService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IClipboardService private readonly clipboardService: IClipboardService,
		@IOpenerService private readonly openerService: IOpenerService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
		@IHostService private readonly hostService: IHostService,
	) {
		super();
	}

	async prompt<T>(prompt: IPrompt<T>): Promise<IAsyncPromptResult<T>> {
		consoleObservableLogger.debug(`>>> Entering prompt(prompt=${prompt})`);
		this.logService.trace('DialogService#prompt', prompt.message);

		const buttons = this.getPromptButtons(prompt);
		consoleObservableLogger.debug(`prompt(prompt=${prompt}): buttons → ${buttons}`);

		const { button, checkboxChecked } = await this.doShow(prompt.type, prompt.message, buttons, prompt.detail, prompt.cancelButton ? buttons.length - 1 : -1 /* Disabled */, prompt.checkbox, undefined, typeof prompt?.custom === 'object' ? prompt.custom : undefined, prompt.token);

		consoleObservableLogger.debug(`<<< Exiting prompt(prompt=${prompt})`);
		return this.getPromptResult(prompt, button, checkboxChecked);
	}

	async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
		consoleObservableLogger.debug(`>>> Entering confirm(confirmation=${confirmation})`);
		this.logService.trace('DialogService#confirm', confirmation.message);

		const buttons = this.getConfirmationButtons(confirmation);
		consoleObservableLogger.debug(`confirm(confirmation=${confirmation}): buttons → ${buttons}`);

		const { button, checkboxChecked } = await this.doShow(confirmation.type ?? 'question', confirmation.message, buttons, confirmation.detail, buttons.length - 1, confirmation.checkbox, undefined, typeof confirmation?.custom === 'object' ? confirmation.custom : undefined, confirmation.token);

		consoleObservableLogger.debug(`<<< Exiting confirm(confirmation=${confirmation})`);
		return { confirmed: button === 0, checkboxChecked };
	}

	async input(input: IInput): Promise<IInputResult> {
		consoleObservableLogger.debug(`>>> Entering input(input=${input})`);
		this.logService.trace('DialogService#input', input.message);

		const buttons = this.getInputButtons(input);
		consoleObservableLogger.debug(`input(input=${input}): buttons → ${buttons}`);

		const { button, checkboxChecked, values } = await this.doShow(input.type ?? 'question', input.message, buttons, input.detail, buttons.length - 1, input?.checkbox, input.inputs, typeof input.custom === 'object' ? input.custom : undefined, input.token);
		consoleObservableLogger.debug(`input(input=${input}): button → ${button}`);

		consoleObservableLogger.debug(`<<< Exiting input(input=${input})`);
		return { confirmed: button === 0, checkboxChecked, values };
	}

	async about(title: string, details: string, detailsToCopy: string): Promise<void> {

		const { button } = await this.doShow(
			Severity.Info,
			title,
			[
				localize({ key: 'copy', comment: ['&& denotes a mnemonic'] }, "&&Copy"),
				localize('ok', "OK")
			],
			details,
			1
		);

		if (button === 0) {
			consoleObservableLogger.debug(`>>> Entering about(title=${title},details=${details},detailsToCopy=${detailsToCopy})`);
			this.clipboardService.writeText(detailsToCopy);
			consoleObservableLogger.debug(`<<< Exiting about(title=${title},details=${details},detailsToCopy=${detailsToCopy})`);
		}
	}

	/** Default link handler for Markdown rendered within a dialog, see {@link openLinkFromMarkdown}. */
	private defaultMarkdownActionHandler(link: string, mdStr: IMarkdownString): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering defaultMarkdownActionHandler(link=${link},mdStr=${mdStr})`);
		consoleObservableLogger.debug(`<<< Exiting defaultMarkdownActionHandler(link=${link},mdStr=${mdStr})`);
		return openLinkFromMarkdown(this.openerService, link, mdStr.isTrusted, true /* skip URL validation to prevent another dialog from showing which is unsupported */);
	}

	private async doShow(type: Severity | DialogType | undefined, message: string, buttons?: string[], detail?: string | IMarkdownString, cancelId?: number, checkbox?: ICheckbox, inputs?: IInputElement[], customOptions?: ICustomDialogOptions, token?: CancellationToken): Promise<IDialogResult> {
		const dialogDisposables = new DisposableStore();

		// A Markdown `detail` is rendered ahead of time into a plain element:
		// the base `Dialog` widget has no Markdown rendering capability of its
		// own (it lives below the platform layer), so it is handed the result
		// via `detailElement` instead of the raw `IMarkdownString`.
		const detailElement = typeof detail === 'object' ? dialogDisposables.add(this.markdownRendererService.render(detail, {
			actionHandler: (link, mdStr) => this.defaultMarkdownActionHandler(link, mdStr),
		})).element : undefined;

		const renderBody = customOptions ? (parent: HTMLElement) => {
			parent.classList.add(...(customOptions.classes || []));
			customOptions.markdownDetails?.forEach(markdownDetail => {
				const result = dialogDisposables.add(this.markdownRendererService.render(markdownDetail.markdown, {
					actionHandler: markdownDetail.actionHandler || ((link, mdStr) => this.defaultMarkdownActionHandler(link, mdStr)),
				}));
				parent.appendChild(result.element);
				result.element.classList.add(...(markdownDetail.classes || []));
			});
		} : undefined;

		const dialog = new Dialog(
			this.layoutService.activeContainer,
			message,
			buttons,
			createWorkbenchDialogOptions({
				detail: typeof detail === 'string' ? detail : undefined,
				detailElement,
				cancelId,
				type: this.getDialogType(type),
				renderBody,
				icon: customOptions?.icon,
				alignment: customOptions?.alignment === 'vertical' ? DialogContentsAlignment.Vertical : DialogContentsAlignment.Horizontal,
				disableCloseAction: customOptions?.disableCloseAction,
				buttonOptions: customOptions?.buttonDetails?.map(detail => ({ sublabel: detail })),
				checkboxLabel: checkbox?.label,
				checkboxChecked: checkbox?.checked,
				inputs
			}, this.keybindingService, this.layoutService, this.hostService, BrowserDialogHandler.ALLOWABLE_COMMANDS)
		);

		dialogDisposables.add(dialog);

		if (token) {
			dialogDisposables.add(token.onCancellationRequested(() => dialogDisposables.dispose()));
		}

		const result = await dialog.show();
		dialogDisposables.dispose();

		return result;
	}
}
