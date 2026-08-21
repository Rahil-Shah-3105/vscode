consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../../base/common/codicons.js';
import { DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../../base/common/map.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { URI } from '../../../../../../base/common/uri.js';
import { localize } from '../../../../../../nls.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IQuickInputButton, IQuickInputService, IQuickTreeItem } from '../../../../../../platform/quickinput/common/quickInput.js';
import { IPreferencesService } from '../../../../../services/preferences/common/preferences.js';
import { ConfirmedReason, ToolConfirmKind } from '../../chatService/chatService.js';
import { ChatConfiguration } from '../../constants.js';
import {
	ILanguageModelToolConfirmationActions,
	ILanguageModelToolConfirmationContribution,
	ILanguageModelToolConfirmationContributionQuickTreeItem,
	ILanguageModelToolConfirmationRef
} from '../languageModelToolsConfirmationService.js';
import { extractUrlPatterns, getPatternLabel, isUrlApproved, IUrlApprovalSettings } from './chatUrlFetchingPatterns.js';

const trashButton: IQuickInputButton = {
	iconClass: ThemeIcon.asClassName(Codicon.trash),
	tooltip: localize('delete', "Delete")
};

export class ChatUrlFetchingConfirmationContribution implements ILanguageModelToolConfirmationContribution {
	readonly canUseDefaultApprovals = false;

	constructor(
		private readonly _getURLS: (parameters: unknown) => string[] | undefined,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IQuickInputService private readonly _quickInputService: IQuickInputService,
		@IPreferencesService private readonly _preferencesService: IPreferencesService
	) { }

	getPreConfirmAction(ref: ILanguageModelToolConfirmationRef): ConfirmedReason | undefined {
		consoleObservableLogger.debug(`>>> Entering getPreConfirmAction(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting getPreConfirmAction(ref=${ref})`);
		return this._checkApproval(ref, true);
	}

	getPostConfirmAction(ref: ILanguageModelToolConfirmationRef): ConfirmedReason | undefined {
		consoleObservableLogger.debug(`>>> Entering getPostConfirmAction(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting getPostConfirmAction(ref=${ref})`);
		return this._checkApproval(ref, false);
	}

	private _checkApproval(ref: ILanguageModelToolConfirmationRef, checkRequest: boolean): ConfirmedReason | undefined {
		const urls = this._getURLS(ref.parameters);
		consoleObservableLogger.debug(`_checkApproval(ref=${ref},checkRequest=${checkRequest}): urls → ${urls}`);
		if (!urls || urls.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _checkApproval(ref=${ref},checkRequest=${checkRequest})`);
			consoleObservableLogger.error(`Exception in _checkApproval(ref=${ref},checkRequest=${checkRequest}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _checkApproval(ref=${ref},checkRequest=${checkRequest})`);
			return undefined;
		}

		const approvedUrls = this._getApprovedUrls();
		consoleObservableLogger.debug(`_checkApproval(ref=${ref},checkRequest=${checkRequest}): approvedUrls → ${approvedUrls}`);

		// Check if all URLs are approved
		const allApproved = urls.every(url => {
			try {
				const uri = URI.parse(url);
				consoleObservableLogger.debug(`_checkApproval(ref=${ref},checkRequest=${checkRequest}): uri → ${uri}`);
				return isUrlApproved(uri, approvedUrls, checkRequest);
			} catch {
				return false;
			}
		});

		if (allApproved) {
			return {
				type: ToolConfirmKind.Setting,
				id: ChatConfiguration.AutoApprovedUrls
			};
		}

		return undefined;
	}

	getPreConfirmActions(ref: ILanguageModelToolConfirmationRef): ILanguageModelToolConfirmationActions[] {
		consoleObservableLogger.debug(`>>> Entering getPreConfirmActions(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting getPreConfirmActions(ref=${ref})`);
		return this._getConfirmActions(ref, true);
	}

	getPostConfirmActions(ref: ILanguageModelToolConfirmationRef): ILanguageModelToolConfirmationActions[] {
		consoleObservableLogger.debug(`>>> Entering getPostConfirmActions(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting getPostConfirmActions(ref=${ref})`);
		return this._getConfirmActions(ref, false);
	}

	private _getConfirmActions(ref: ILanguageModelToolConfirmationRef, forRequest: boolean): ILanguageModelToolConfirmationActions[] {
		const urls = this._getURLS(ref.parameters);
		consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): urls → ${urls}`);
		if (!urls || urls.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _getConfirmActions(ref=${ref},forRequest=${forRequest})`);
			consoleObservableLogger.debug(`<<< Exiting _getConfirmActions(ref=${ref},forRequest=${forRequest})`);
			return [];
		}

		//remove query strings
		const urlsWithoutQuery = urls.map(u => u.split('?')[0]);
		consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): urlsWithoutQuery → ${urlsWithoutQuery}`);

		const actions: ILanguageModelToolConfirmationActions[] = [];

		// Get unique URLs (may have duplicates)
		const uniqueUrls = Array.from(new Set(urlsWithoutQuery)).map(u => URI.parse(u));
		consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): uniqueUrls → ${uniqueUrls}`);

		// For each URL, get its patterns
		const urlPatterns = new ResourceMap<string[]>(uniqueUrls.map(u => [u, extractUrlPatterns(u)] as const));
		consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): urlPatterns → ${urlPatterns}`);

		// If only one URL, show quick actions for specific patterns
		if (urlPatterns.size === 1) {
			const uri = uniqueUrls[0];
			const patterns = urlPatterns.get(uri)!;
			consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): patterns → ${patterns}`);

			// Show top 2 most relevant patterns as quick actions
			const topPatterns = patterns.slice(0, 2);
			consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): topPatterns → ${topPatterns}`);
			for (const pattern of topPatterns) {
				const patternLabel = getPatternLabel(uri, pattern);
				actions.push({
					label: forRequest
						? localize('approveRequestTo', "Allow requests to {0}", patternLabel)
						: localize('approveResponseFrom', "Allow responses from {0}", patternLabel),
					select: async () => {
						await this._approvePattern(pattern, forRequest, !forRequest);
						consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): patternLabel → ${patternLabel}`);
						return true;
					}
				});
			}

			// "More options" action
			actions.push({
				label: localize('moreOptions', "Allow requests to..."),
				select: async () => {
					const result = await this._showMoreOptions(ref, [{ uri, patterns }], forRequest);
					consoleObservableLogger.debug(`_getConfirmActions(ref=${ref},forRequest=${forRequest}): result → ${result}`);
					return result;
				}
			});
		} else {
			// Multiple URLs - show "More options" only
			actions.push({
				label: localize('moreOptionsMultiple', "Configure URL Approvals..."),
				select: async () => {
					await this._showMoreOptions(ref, [...urlPatterns].map(([uri, patterns]) => ({ uri, patterns })), forRequest);
					return true;
				}
			});
		}

		return actions;
	}

	private async _showMoreOptions(ref: ILanguageModelToolConfirmationRef, urls: { uri: URI; patterns: string[] }[], forRequest: boolean): Promise<boolean> {
		interface IPatternTreeItem extends IQuickTreeItem {
			pattern: string;
			approvalType?: 'request' | 'response';
			children?: IPatternTreeItem[];
		}

		return new Promise<boolean>((resolve) => {
		consoleObservableLogger.debug(`>>> Entering _showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest})`);
			const disposables = new DisposableStore();
			const quickTree = disposables.add(this._quickInputService.createQuickTree<IPatternTreeItem>());
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): disposables → ${disposables}`);
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): quickTree → ${quickTree}`);
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): quickTree.ignoreFocusOut → ${quickTree.ignoreFocusOut}`);
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): quickTree.sortByLabel → ${quickTree.sortByLabel}`);
			quickTree.ignoreFocusOut = true;
			quickTree.sortByLabel = false;
			quickTree.placeholder = localize('selectApproval', "Select URL pattern to approve");

			const treeItems: IPatternTreeItem[] = [];
			const approvedUrls = this._getApprovedUrls();
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): approvedUrls → ${approvedUrls}`);
			const dedupedPatterns = new Set<string>();
			consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): dedupedPatterns → ${dedupedPatterns}`);

			for (const { uri, patterns } of urls) {
				for (const pattern of patterns.slice().sort((a, b) => b.length - a.length)) {
					if (dedupedPatterns.has(pattern)) {
						continue;
					}
					dedupedPatterns.add(pattern);
					const settings = approvedUrls[pattern];
					const requestChecked = typeof settings === 'boolean' ? settings : (settings?.approveRequest ?? false);
					consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): requestChecked → ${requestChecked}`);
					const responseChecked = typeof settings === 'boolean' ? settings : (settings?.approveResponse ?? false);

					treeItems.push({
						label: getPatternLabel(uri, pattern),
						pattern,
						checked: requestChecked && responseChecked ? true : (!requestChecked && !responseChecked ? false : 'mixed'),
						collapsed: true,
						children: [
							{
								label: localize('allowRequestsCheckbox', "Make requests without confirmation"),
								pattern,
								approvalType: 'request',
								checked: requestChecked
							},
							{
								label: localize('allowResponsesCheckbox', "Allow responses without confirmation"),
								pattern,
								approvalType: 'response',
								checked: responseChecked
							}
						],
					});
				}
			}

			quickTree.setItemTree(treeItems);

			const updateApprovals = () => {
				consoleObservableLogger.debug('>>> Entering updateApprovals()');
				const current = { ...this._getApprovedUrls() };
				for (const item of quickTree.itemTree) {
					consoleObservableLogger.debug(`updateApprovals(): current → ${current}`);
					// root-level items

					const allowPre = item.children?.find(c => c.approvalType === 'request')?.checked;
					consoleObservableLogger.debug(`updateApprovals(): allowPre → ${allowPre}`);
					const allowPost = item.children?.find(c => c.approvalType === 'response')?.checked;
					consoleObservableLogger.debug(`updateApprovals(): allowPost → ${allowPost}`);

					if (allowPost && allowPre) {
						current[item.pattern] = true;
					} else if (!allowPost && !allowPre) {
						delete current[item.pattern];
					} else {
						current[item.pattern] = {
							approveRequest: !!allowPre || undefined,
							approveResponse: !!allowPost || undefined,
						};
					}
				}

				consoleObservableLogger.debug('<<< Exiting updateApprovals()');
				return this._configurationService.updateValue(ChatConfiguration.AutoApprovedUrls, current);
			};

			disposables.add(quickTree.onDidAccept(async () => {
				quickTree.busy = true;
				consoleObservableLogger.debug(`_showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest}): quickTree.busy → ${quickTree.busy}`);
				await updateApprovals();
				resolve(!!this._checkApproval(ref, forRequest));
				quickTree.hide();
			}));

			disposables.add(quickTree.onDidHide(() => {
				updateApprovals();
				disposables.dispose();
				resolve(false);
			}));

			quickTree.show();
		});
		consoleObservableLogger.debug(`<<< Exiting _showMoreOptions(ref=${ref},urls=${urls},forRequest=${forRequest})`);
	}

	private async _approvePattern(pattern: string, approveRequest: boolean, approveResponse: boolean): Promise<void> {
		const approvedUrls = { ...this._getApprovedUrls() };
		consoleObservableLogger.debug(`_approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse}): approvedUrls → ${approvedUrls}`);

		// Merge with existing settings for this pattern
		const existingSettings = approvedUrls[pattern];
		let existingRequest = false;
		consoleObservableLogger.debug(`_approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse}): existingRequest → ${existingRequest}`);
		let existingResponse = false;
		consoleObservableLogger.debug(`_approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse}): existingResponse → ${existingResponse}`);
		if (typeof existingSettings === 'boolean') {
			consoleObservableLogger.debug(`>>> Entering _approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse})`);
			existingRequest = existingSettings;
			consoleObservableLogger.debug(`<<< Exiting _approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse})`);
			existingResponse = existingSettings;
		} else if (existingSettings) {
			existingRequest = existingSettings.approveRequest ?? false;
			existingResponse = existingSettings.approveResponse ?? false;
		}

		const mergedRequest = approveRequest || existingRequest;
		const mergedResponse = approveResponse || existingResponse;

		// Create the approval settings
		let value: boolean | IUrlApprovalSettings;
		if (mergedRequest === mergedResponse) {
			value = mergedRequest;
		} else {
			value = { approveRequest: mergedRequest, approveResponse: mergedResponse };
		}

		consoleObservableLogger.debug(`_approvePattern(pattern=${pattern},approveRequest=${approveRequest},approveResponse=${approveResponse}): value → ${value}`);
		approvedUrls[pattern] = value;

		await this._configurationService.updateValue(
			ChatConfiguration.AutoApprovedUrls,
			approvedUrls
		);
	}

	getManageActions(): ILanguageModelToolConfirmationContributionQuickTreeItem[] {
		const approvedUrls = { ...this._getApprovedUrls() };
		consoleObservableLogger.debug(`getManageActions(): approvedUrls → ${approvedUrls}`);
		const items: ILanguageModelToolConfirmationContributionQuickTreeItem[] = [];

		for (const [pattern, settings] of Object.entries(approvedUrls)) {
			consoleObservableLogger.debug('>>> Entering getManageActions()');
			const label = pattern;
			let description: string;

			if (typeof settings === 'boolean') {
				description = settings
					? localize('approveAll', "Approve all")
					: localize('denyAll', "Deny all");
			} else {
				const parts: string[] = [];
				if (settings.approveRequest) {
					parts.push(localize('requests', "requests"));
				}
				if (settings.approveResponse) {
					parts.push(localize('responses', "responses"));
				}
				description = parts.length > 0
					? localize('approves', "Approves {0}", parts.join(', '))
					: localize('noApprovals', "No approvals");
			}

			const item: ILanguageModelToolConfirmationContributionQuickTreeItem = {
				label,
				description,
				buttons: [trashButton],
				checked: true,
				onDidChangeChecked: (checked) => {
					if (checked) {
						approvedUrls[pattern] = settings;
					} else {
						delete approvedUrls[pattern];
					}

					this._configurationService.updateValue(ChatConfiguration.AutoApprovedUrls, approvedUrls);
				}
			};

			consoleObservableLogger.debug('<<< Exiting getManageActions()');
			items.push(item);
		}

		items.push({
			pickable: false,
			label: localize('moreOptionsManage', "More Options..."),
			description: localize('openSettings', "Open settings"),
			onDidOpen: () => {
				this._preferencesService.openUserSettings({ query: ChatConfiguration.AutoApprovedUrls });
			}
		});

		return items;
	}

	async reset(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering reset()');
		await this._configurationService.updateValue(
			ChatConfiguration.AutoApprovedUrls,
			{}
		);
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

	private _getApprovedUrls(): Readonly<Record<string, boolean | IUrlApprovalSettings>> {
		consoleObservableLogger.debug('>>> Entering _getApprovedUrls()');
		consoleObservableLogger.debug('<<< Exiting _getApprovedUrls()');
		return this._configurationService.getValue<Record<string, boolean | IUrlApprovalSettings>>(
			ChatConfiguration.AutoApprovedUrls
		) || {};
	}
}
