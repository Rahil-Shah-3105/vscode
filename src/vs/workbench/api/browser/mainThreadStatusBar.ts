consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MainThreadStatusBarShape, MainContext, ExtHostContext, StatusBarItemDto, ExtHostStatusBarShape } from '../common/extHost.protocol.js';
import { ThemeColor } from '../../../base/common/themables.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { DisposableMap, toDisposable, Disposable } from '../../../base/common/lifecycle.js';
import { Command } from '../../../editor/common/languages.js';
import { IAccessibilityInformation } from '../../../platform/accessibility/common/accessibility.js';
import { IMarkdownString } from '../../../base/common/htmlContent.js';
import { IExtensionStatusBarItemService, StatusBarUpdateKind } from './statusBarExtensionPoint.js';
import { IStatusbarEntry, StatusbarAlignment } from '../../services/statusbar/browser/statusbar.js';
import { IManagedHoverTooltipMarkdownString } from '../../../base/browser/ui/hover/hover.js';
import { CancellationToken } from '../../../base/common/cancellation.js';

@extHostNamedCustomer(MainContext.MainThreadStatusBar)
export class MainThreadStatusBar extends Disposable implements MainThreadStatusBarShape {

	private readonly _proxy: ExtHostStatusBarShape;
	private readonly _entryDisposables = this._register(new DisposableMap<string>());

	constructor(
		extHostContext: IExtHostContext,
		@IExtensionStatusBarItemService private readonly statusbarService: IExtensionStatusBarItemService
	) {
		super();
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostStatusBar);

		// once, at startup read existing items and send them over
		const entries: StatusBarItemDto[] = [];
		for (const [entryId, item] of statusbarService.getEntries()) {
			entries.push(asDto(entryId, item));
		}

		this._proxy.$acceptStaticEntries(entries);

		this._register(statusbarService.onDidChange(e => {
			if (e.added) {
				this._proxy.$acceptStaticEntries([asDto(e.added[0], e.added[1])]);
			}
		}));

		function asDto(entryId: string, item: { entry: IStatusbarEntry; alignment: StatusbarAlignment; priority: number }): StatusBarItemDto {
			consoleObservableLogger.debug(`>>> Entering asDto(entryId=${entryId},item=${item})`);
			consoleObservableLogger.debug(`<<< Exiting asDto(entryId=${entryId},item=${item})`);
			return {
				entryId,
				name: item.entry.name,
				text: item.entry.text,
				tooltip: item.entry.tooltip as string | undefined,
				command: typeof item.entry.command === 'string' ? item.entry.command : typeof item.entry.command === 'object' ? item.entry.command.id : undefined,
				priority: item.priority,
				alignLeft: item.alignment === StatusbarAlignment.LEFT,
				accessibilityInformation: item.entry.ariaLabel ? { label: item.entry.ariaLabel, role: item.entry.role } : undefined
			};
		}
	}

	$setEntry(entryId: string, id: string, extensionId: string | undefined, name: string, text: string, tooltip: IMarkdownString | string | undefined, hasTooltipProvider: boolean, command: Command | undefined, color: string | ThemeColor | undefined, backgroundColor: ThemeColor | undefined, alignLeft: boolean, priority: number | undefined, accessibilityInformation: IAccessibilityInformation | undefined): void {
		const tooltipOrTooltipProvider = hasTooltipProvider
			? {
				markdown: (cancellation: CancellationToken) => {
					consoleObservableLogger.debug(`>>> Entering $setEntry(entryId=${entryId},id=${id},extensionId=${extensionId},name=${name},text=${text},tooltip=${tooltip},hasTooltipProvider=${hasTooltipProvider},command=${command},color=${color},backgroundColor=${backgroundColor},alignLeft=${alignLeft},priority=${priority},accessibilityInformation=${accessibilityInformation})`);
					return this._proxy.$provideTooltip(entryId, cancellation);
				},
				markdownNotSupportedFallback: undefined
			} satisfies IManagedHoverTooltipMarkdownString
			: tooltip;

		const kind = this.statusbarService.setOrUpdateEntry(entryId, id, extensionId, name, text, tooltipOrTooltipProvider, command, color, backgroundColor, alignLeft, priority, accessibilityInformation);
		consoleObservableLogger.debug(`$setEntry(entryId=${entryId},id=${id},extensionId=${extensionId},name=${name},text=${text},tooltip=${tooltip},hasTooltipProvider=${hasTooltipProvider},command=${command},color=${color},backgroundColor=${backgroundColor},alignLeft=${alignLeft},priority=${priority},accessibilityInformation=${accessibilityInformation}): kind → ${kind}`);
		if (kind === StatusBarUpdateKind.DidDefine) {
			const disposable = toDisposable(() => this.statusbarService.unsetEntry(entryId));
			this._entryDisposables.set(entryId, disposable);
			consoleObservableLogger.debug(`$setEntry(entryId=${entryId},id=${id},extensionId=${extensionId},name=${name},text=${text},tooltip=${tooltip},hasTooltipProvider=${hasTooltipProvider},command=${command},color=${color},backgroundColor=${backgroundColor},alignLeft=${alignLeft},priority=${priority},accessibilityInformation=${accessibilityInformation}): disposable → ${disposable}`);
		}
	}

	$disposeEntry(entryId: string) {
		consoleObservableLogger.debug(`>>> Entering disposeEntry(entryId=${entryId})`);
		this._entryDisposables.deleteAndDispose(entryId);
		consoleObservableLogger.debug(`<<< Exiting disposeEntry(entryId=${entryId})`);
	}
}
