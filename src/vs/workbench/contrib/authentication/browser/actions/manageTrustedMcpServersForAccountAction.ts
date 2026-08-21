consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { fromNow } from '../../../../../base/common/date.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../../platform/quickinput/common/quickInput.js';
import { AllowedMcpServer } from '../../../../services/authentication/browser/authenticationMcpAccessService.js';
import { IAuthenticationService } from '../../../../services/authentication/common/authentication.js';
import { IAuthenticationQueryService, IAccountQuery } from '../../../../services/authentication/common/authenticationQuery.js';
import { ChatContextKeys } from '../../../chat/common/actions/chatContextKeys.js';
import { IMcpService } from '../../../mcp/common/mcpTypes.js';

export class ManageTrustedMcpServersForAccountAction extends Action2 {
	constructor() {
		super({
			id: '_manageTrustedMCPServersForAccount',
			title: localize2('manageTrustedMcpServersForAccount', "Manage Trusted MCP Servers For Account"),
			category: localize2('accounts', "Accounts"),
			f1: true,
			precondition: ContextKeyExpr.and(ChatContextKeys.Setup.hidden.negate(), ChatContextKeys.Setup.disabledInWorkspace.negate())
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override run(accessor: ServicesAccessor, options?: { providerId: string; accountLabel: string }): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},options=${options})`);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): instantiationService → ${instantiationService}`);
		consoleObservableLogger.debug(`<<< Exiting run(options=${options})`);
		return instantiationService.createInstance(ManageTrustedMcpServersForAccountActionImpl).run(options);
	}
}

interface TrustedMcpServersQuickPickItem extends IQuickPickItem {
	mcpServer: AllowedMcpServer;
	lastUsed?: number;
}

class ManageTrustedMcpServersForAccountActionImpl {
	constructor(
		@IMcpService private readonly _mcpServerService: IMcpService,
		@IDialogService private readonly _dialogService: IDialogService,
		@IQuickInputService private readonly _quickInputService: IQuickInputService,
		@IAuthenticationService private readonly _mcpServerAuthenticationService: IAuthenticationService,
		@IAuthenticationQueryService private readonly _authenticationQueryService: IAuthenticationQueryService,
		@ICommandService private readonly _commandService: ICommandService
	) { }

	async run(options?: { providerId: string; accountLabel: string }) {
		const accountQuery = await this._resolveAccountQuery(options?.providerId, options?.accountLabel);
		if (!accountQuery) {
			return;
		}

		const items = await this._getItems(accountQuery);
		if (!items.length) {
			return;
		}
		const picker = this._createQuickPick(accountQuery);
		picker.items = items;
		picker.selectedItems = items.filter((i): i is TrustedMcpServersQuickPickItem => i.type !== 'separator' && !!i.picked);
		picker.show();
	}

	//#region Account Query Resolution

	private async _resolveAccountQuery(providerId: string | undefined, accountLabel: string | undefined): Promise<IAccountQuery | undefined> {
		if (providerId && accountLabel) {
			consoleObservableLogger.debug(`>>> Entering _resolveAccountQuery(providerId=${providerId},accountLabel=${accountLabel})`);
			return this._authenticationQueryService.provider(providerId).account(accountLabel);
		}

		const accounts = await this._getAllAvailableAccounts();
		const pick = await this._quickInputService.pick(accounts, {
			placeHolder: localize('pickAccount', "Pick an account to manage trusted MCP servers for"),
			matchOnDescription: true,
		});

		consoleObservableLogger.debug(`_resolveAccountQuery(providerId=${providerId},accountLabel=${accountLabel}): pick → ${pick}`);
		consoleObservableLogger.debug(`_resolveAccountQuery(providerId=${providerId},accountLabel=${accountLabel}): accounts → ${accounts}`);
		return pick ? this._authenticationQueryService.provider(pick.providerId).account(pick.label) : undefined;
	}

	private async _getAllAvailableAccounts() {
		consoleObservableLogger.debug('>>> Entering _getAllAvailableAccounts()');
		const accounts = [];
		for (const providerId of this._mcpServerAuthenticationService.getProviderIds()) {
			const provider = this._mcpServerAuthenticationService.getProvider(providerId);
			consoleObservableLogger.debug(`_getAllAvailableAccounts(): provider → ${provider}`);
			const sessions = await this._mcpServerAuthenticationService.getSessions(providerId);
			consoleObservableLogger.debug(`_getAllAvailableAccounts(): sessions → ${sessions}`);
			const uniqueLabels = new Set<string>();
			consoleObservableLogger.debug(`_getAllAvailableAccounts(): uniqueLabels → ${uniqueLabels}`);

			for (const session of sessions) {
				if (!uniqueLabels.has(session.account.label)) {
					uniqueLabels.add(session.account.label);
					accounts.push({
						providerId,
						label: session.account.label,
						description: provider.label
					});
				}
			}
		}
		consoleObservableLogger.debug('<<< Exiting _getAllAvailableAccounts()');
		return accounts;
	}

	//#endregion

	//#region Item Retrieval and Quick Pick Creation

	private async _getItems(accountQuery: IAccountQuery) {
		consoleObservableLogger.debug(`>>> Entering _getItems(accountQuery=${accountQuery})`);
		const allowedMcpServers = accountQuery.mcpServers().getAllowedMcpServers();
		const serverIdToLabel = new Map<string, string>(this._mcpServerService.servers.get().map(s => [s.definition.id, s.definition.label]));
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): allowedMcpServers → ${allowedMcpServers}`);
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): serverIdToLabel → ${serverIdToLabel}`);
		const withLastUsed = <T extends AllowedMcpServer>(server: T): T => {
			const usage = accountQuery.mcpServer(server.id).getUsage();
			consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): usage → ${usage}`);
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): withLastUsed → ${withLastUsed}`);
			return { ...server, lastUsed: usage.length > 0 ? Math.max(...usage.map(u => u.lastUsed)) : server.lastUsed };
		};

		// Agent-host MCP servers run inside the agent-host process and are not registered with the
		// workbench `IMcpService`, so they are kept regardless of the registry and surfaced in their
		// own per-host section(s) rather than being filtered out.
		const agentHostServers = allowedMcpServers
			.filter((server): server is AllowedMcpServer & { agentHost: NonNullable<AllowedMcpServer['agentHost']> } => !!server.agentHost)
			.map(withLastUsed);

		// Workbench MCP servers: filter out any not in the current list of servers, and use the
		// server name from the MCP service.
		const workbenchServers = allowedMcpServers
			.filter(server => !server.agentHost && serverIdToLabel.has(server.id))
			.map(server => withLastUsed({ ...server, name: serverIdToLabel.get(server.id)! }));

		if (!agentHostServers.length && !workbenchServers.length) {
			this._dialogService.info(localize('noTrustedMcpServers', "This account has not been used by any MCP servers."));
			return [];
		}

		const trustedServers = workbenchServers.filter(s => s.trusted);
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): trustedServers → ${trustedServers}`);
		const otherServers = workbenchServers.filter(s => !s.trusted);
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): otherServers → ${otherServers}`);
		const sortByLastUsed = (a: AllowedMcpServer, b: AllowedMcpServer) => (b.lastUsed || 0) - (a.lastUsed || 0);

		const items: Array<TrustedMcpServersQuickPickItem | IQuickPickSeparator> = [
			...otherServers.sort(sortByLastUsed).map(this._toQuickPickItem)
		];

		// One section per distinct agent host, keyed by the stable authority
		// (labels can collide across hosts) but displayed using the label.
		const byAuthority = new Map<string, { label: string; servers: AllowedMcpServer[] }>();
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): byAuthority → ${byAuthority}`);
		for (const server of agentHostServers) {
			const group = byAuthority.get(server.agentHost.authority) ?? { label: server.agentHost.label, servers: [] };
			consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): group → ${group}`);
			group.servers.push(server);
			byAuthority.set(server.agentHost.authority, group);
		}
		const sortedGroups = [...byAuthority.values()].sort((a, b) => a.label.localeCompare(b.label));
		consoleObservableLogger.debug(`_getItems(accountQuery=${accountQuery}): sortedGroups → ${sortedGroups}`);
		for (const { label, servers } of sortedGroups) {
			items.push({ type: 'separator', label: localize({ key: 'agentHostMcpServers', comment: ['The placeholder {0} is the name of an agent host, e.g. a remote machine or the local machine'] }, "MCP Servers in {0}", label) } satisfies IQuickPickSeparator);
			items.push(...servers.sort(sortByLastUsed).map(this._toQuickPickItem));
		}

		items.push({ type: 'separator', label: localize('trustedMcpServers', "Trusted by Microsoft") } satisfies IQuickPickSeparator);
		items.push(...trustedServers.sort(sortByLastUsed).map(this._toQuickPickItem));

		consoleObservableLogger.debug(`<<< Exiting _getItems(accountQuery=${accountQuery})`);
		return items;
	}

	private _toQuickPickItem(mcpServer: AllowedMcpServer): TrustedMcpServersQuickPickItem {
		const lastUsed = mcpServer.lastUsed;
		const description = lastUsed
			? localize({ key: 'accountLastUsedDate', comment: ['The placeholder {0} is a string with time information, such as "3 days ago"'] }, "Last used this account {0}", fromNow(lastUsed, true))
			: localize('notUsed', "Has not used this account");
		let tooltip: string | undefined;
		let disabled: boolean | undefined;
		if (mcpServer.trusted) {
			consoleObservableLogger.debug(`>>> Entering _toQuickPickItem(mcpServer=${mcpServer})`);
			tooltip = localize('trustedMcpServerTooltip', "This MCP server is trusted by Microsoft and\nalways has access to this account");
			disabled = true;
			consoleObservableLogger.debug(`_toQuickPickItem(mcpServer=${mcpServer}): tooltip → ${tooltip}`);
		}
		return {
			label: mcpServer.name,
			mcpServer,
			description,
			tooltip,
			disabled,
			buttons: [{
				tooltip: localize('accountPreferences', "Manage account preferences for this MCP server"),
				iconClass: ThemeIcon.asClassName(Codicon.settingsGear),
			}],
			picked: mcpServer.allowed === undefined || mcpServer.allowed
		};
	}

	private _createQuickPick(accountQuery: IAccountQuery) {
		consoleObservableLogger.debug(`>>> Entering _createQuickPick(accountQuery=${accountQuery})`);
		const disposableStore = new DisposableStore();
		const quickPick = disposableStore.add(this._quickInputService.createQuickPick<TrustedMcpServersQuickPickItem>({ useSeparators: true }));
		consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): disposableStore → ${disposableStore}`);
		consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): quickPick → ${quickPick}`);

		// Configure quick pick
		quickPick.canSelectMany = true;
		consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): quickPick.canSelectMany → ${quickPick.canSelectMany}`);
		consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): quickPick.customButton → ${quickPick.customButton}`);
		quickPick.customButton = true;
		quickPick.customLabel = localize('manageTrustedMcpServers.cancel', 'Cancel');
		quickPick.customButtonSecondary = true;
		consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): quickPick.customButtonSecondary → ${quickPick.customButtonSecondary}`);
		quickPick.title = localize('manageTrustedMcpServers', "Manage Trusted MCP Servers");
		quickPick.placeholder = localize('manageMcpServers', "Choose which MCP servers can access this account");

		// Set up event handlers
		disposableStore.add(quickPick.onDidAccept(() => {
			quickPick.hide();
			const allServers = quickPick.items
				.filter((item: any): item is TrustedMcpServersQuickPickItem => item.type !== 'separator')
				.map((i: any) => i.mcpServer);

			const selectedServers = new Set(quickPick.selectedItems.map((i: any) => i.mcpServer));
			consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): selectedServers → ${selectedServers}`);

			for (const mcpServer of allServers) {
				const isAllowed = selectedServers.has(mcpServer);
				consoleObservableLogger.debug(`_createQuickPick(accountQuery=${accountQuery}): isAllowed → ${isAllowed}`);
				accountQuery.mcpServer(mcpServer.id).setAccessAllowed(isAllowed, mcpServer.name);
			}
		}));
		disposableStore.add(quickPick.onDidHide(() => disposableStore.dispose()));
		disposableStore.add(quickPick.onDidCustom(() => quickPick.hide()));
		disposableStore.add(quickPick.onDidTriggerItemButton((e: any) =>
			this._commandService.executeCommand('_manageAccountPreferencesForMcpServer', e.item.mcpServer.id, accountQuery.providerId)
		));

		consoleObservableLogger.debug(`<<< Exiting _createQuickPick(accountQuery=${accountQuery})`);
		return quickPick;
	}

	//#endregion
}
