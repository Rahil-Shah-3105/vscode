/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { IManagedHover } from '../../../../base/browser/ui/hover/hover.js';
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { renderIcon } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { verifiedPublisherIcon } from '../../../services/extensionManagement/common/extensionsIcons.js';
import { IMcpServerContainer, IWorkbenchMcpServer, McpServerInstallState } from '../common/mcpTypes.js';
import { IThemeService, registerThemingParticipant } from '../../../../platform/theme/common/themeService.js';
import { isDark } from '../../../../platform/theme/common/theme.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { McpServerStatusAction } from './mcpServerActions.js';
import { reset } from '../../../../base/browser/dom.js';
import { mcpLicenseIcon, mcpServerIcon, mcpServerRemoteIcon, mcpServerWorkspaceIcon, mcpStarredIcon } from './mcpServerIcons.js';
import { escapeMarkdownSyntaxTokens, MarkdownString } from '../../../../base/common/htmlContent.js';
import { ExtensionHoverOptions, ExtensionIconBadge } from '../../extensions/browser/extensionsWidgets.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { LocalMcpServerScope } from '../../../services/mcp/common/mcpWorkbenchManagementService.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { registerColor } from '../../../../platform/theme/common/colorUtils.js';
import { textLinkForeground } from '../../../../platform/theme/common/colorRegistry.js';
import { IMarkdownRendererService } from '../../../../platform/markdown/browser/markdownRenderer.js';

export abstract class McpServerWidget extends Disposable implements IMcpServerContainer {
	private _mcpServer: IWorkbenchMcpServer | null = null;
	get mcpServer(): IWorkbenchMcpServer | null { return this._mcpServer; }
	set mcpServer(mcpServer: IWorkbenchMcpServer | null) { this._mcpServer = mcpServer; this.update(); }
	update(): void { this.render(); }
	abstract render(): void;
}

export function onClick(element: HTMLElement, callback: () => void): IDisposable {
	const disposables: DisposableStore = new DisposableStore();
	disposables.add(dom.addDisposableListener(element, dom.EventType.CLICK, dom.finalHandler(callback)));
	disposables.add(dom.addDisposableListener(element, dom.EventType.KEY_UP, e => {
		const keyboardEvent = new StandardKeyboardEvent(e);
		consoleObservableLogger.debug(`onClick(element=${element},callback=${callback}): keyboardEvent → ${keyboardEvent}`);
		if (keyboardEvent.equals(KeyCode.Space) || keyboardEvent.equals(KeyCode.Enter)) {
			e.preventDefault();
			e.stopPropagation();
			callback();
		}
	}));
	consoleObservableLogger.debug('>>> Entering render()');
	consoleObservableLogger.debug(`render(): this.iconUrl → ${this.iconUrl}`);
	consoleObservableLogger.debug('<<< Exiting render()');
	return disposables;
}

export class McpServerIconWidget extends McpServerWidget {

	private readonly iconLoadingDisposable = this._register(new MutableDisposable());
	private readonly element: HTMLElement;
	private readonly iconElement: HTMLImageElement;
	private readonly codiconIconElement: HTMLElement;

	private iconUrl: string | undefined;

	constructor(
		container: HTMLElement,
		@IThemeService private readonly themeService: IThemeService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},themeService=${themeService})`);
		this.element = dom.append(container, dom.$('.extension-icon'));

		this.iconElement = dom.append(this.element, dom.$('img.icon', { alt: '' }));
		this.iconElement.style.display = 'none';

		this.codiconIconElement = dom.append(this.element, dom.$(ThemeIcon.asCSSSelector(mcpServerIcon)));
		this.codiconIconElement.style.display = 'none';

		this.render();
		this._register(toDisposable(() => this.clear()));
		this._register(this.themeService.onDidColorThemeChange(() => this.render()));
	}

	private clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.iconUrl = undefined;
		this.iconElement.src = '';
		this.iconElement.style.display = 'none';
		consoleObservableLogger.debug(`clear(): this.iconUrl → ${this.iconUrl}`);
		this.codiconIconElement.style.display = 'none';
		this.codiconIconElement.className = ThemeIcon.asClassName(mcpServerIcon);
		this.iconLoadingDisposable.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	render(): void {
		if (!this.mcpServer) {
			consoleObservableLogger.debug('>>> Entering render()');
			this.clear();
			return;
		}

		if (this.mcpServer.icon) {
			const type = this.themeService.getColorTheme().type;
			consoleObservableLogger.debug(`render(): type → ${type}`);
			const iconUrl = isDark(type) ? this.mcpServer.icon.dark : this.mcpServer.icon.light;
			if (this.iconUrl !== iconUrl) {
				this.iconElement.style.display = 'inherit';
				this.codiconIconElement.style.display = 'none';
				this.iconUrl = iconUrl;
				this.iconLoadingDisposable.value = dom.addDisposableListener(this.iconElement, 'error', () => {
					this.iconElement.style.display = 'none';
					this.codiconIconElement.style.display = 'inherit';
				}, { once: true });
				this.iconElement.src = this.iconUrl;
				if (!this.iconElement.complete) {
					this.iconElement.style.visibility = 'hidden';
					this.iconElement.onload = () => this.iconElement.style.visibility = 'inherit';
				} else {
					this.iconElement.style.visibility = 'inherit';
				}
			}
		} else {
			this.iconUrl = undefined;
			this.iconElement.style.display = 'none';
			this.iconElement.src = '';
			this.codiconIconElement.className = this.mcpServer.codicon ? `codicon ${this.mcpServer.codicon}` : ThemeIcon.asClassName(mcpServerIcon);
			this.codiconIconElement.style.display = 'inherit';
			this.iconLoadingDisposable.clear();
		}
	}
}

export class PublisherWidget extends McpServerWidget {

	private element: HTMLElement | undefined;
	private containerHover: IManagedHover | undefined;

	private readonly disposables = this._register(new DisposableStore());

	constructor(
		readonly container: HTMLElement,
		private small: boolean,
		@IHoverService private readonly hoverService: IHoverService,
		@IOpenerService private readonly openerService: IOpenerService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},small=${small},hoverService=${hoverService},openerService=${openerService})`);

		this.render();
		this._register(toDisposable(() => this.clear()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},small=${small},hoverService=${hoverService},openerService=${openerService})`);
	}

	private clear(): void {
		this.element?.remove();
		this.disposables.clear();
	}

	render(): void {
		this.clear();
		if (!this.mcpServer?.publisherDisplayName) {
			return;
		}

		this.element = dom.append(this.container, dom.$('.publisher'));
		const publisherDisplayName = dom.$('.publisher-name.ellipsis');
		publisherDisplayName.textContent = this.mcpServer.publisherDisplayName;
		consoleObservableLogger.debug(`render(): publisherDisplayName → ${publisherDisplayName}`);
		consoleObservableLogger.debug(`render(): publisherDisplayName.textContent → ${publisherDisplayName.textContent}`);

		const verifiedPublisher = dom.$('.verified-publisher');
		consoleObservableLogger.debug(`render(): verifiedPublisher → ${verifiedPublisher}`);
		dom.append(verifiedPublisher, dom.$('span.extension-verified-publisher.clickable'), renderIcon(verifiedPublisherIcon));

		if (this.small) {
			if (this.mcpServer.gallery?.publisherDomain?.verified) {
				dom.append(this.element, verifiedPublisher);
			}
			dom.append(this.element, publisherDisplayName);
		} else {
			this.element.classList.toggle('clickable', !!this.mcpServer.gallery?.publisherUrl);
			this.element.setAttribute('role', 'button');
			this.element.tabIndex = 0;

			this.containerHover = this.disposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.element, localize('publisher', "Publisher ({0})", this.mcpServer.publisherDisplayName)));
			dom.append(this.element, publisherDisplayName);

			if (this.mcpServer.gallery?.publisherDomain?.verified) {
				dom.append(this.element, verifiedPublisher);
				const publisherDomainLink = URI.parse(this.mcpServer.gallery?.publisherDomain.link);
				consoleObservableLogger.debug(`render(): publisherDomainLink → ${publisherDomainLink}`);
				verifiedPublisher.tabIndex = 0;
				verifiedPublisher.setAttribute('role', 'button');
				consoleObservableLogger.debug(`render(): verifiedPublisher.tabIndex → ${verifiedPublisher.tabIndex}`);
				this.containerHover.update(localize('verified publisher', "This publisher has verified ownership of {0}", this.mcpServer.gallery?.publisherDomain.link));
				verifiedPublisher.setAttribute('role', 'link');

				dom.append(verifiedPublisher, dom.$('span.extension-verified-publisher-domain', undefined, publisherDomainLink.authority.startsWith('www.') ? publisherDomainLink.authority.substring(4) : publisherDomainLink.authority));
				this.disposables.add(onClick(verifiedPublisher, () => this.openerService.open(publisherDomainLink)));
			}

			if (this.mcpServer.gallery?.publisherUrl) {
				this.disposables.add(onClick(this.element, () => this.openerService.open(this.mcpServer?.gallery?.publisherUrl!)));
			}
		}

	}

}

export class StarredWidget extends McpServerWidget {

	private readonly disposables = this._register(new DisposableStore());

	constructor(
		readonly container: HTMLElement,
		private small: boolean,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},small=${small})`);
		this.container.classList.add('extension-ratings');
		if (this.small) {
			container.classList.add('small');
		}

		this.render();
		this._register(toDisposable(() => this.clear()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},small=${small})`);
	}

	private clear(): void {
		this.container.innerText = '';
		this.disposables.clear();
	}

	render(): void {
		this.clear();

		if (!this.mcpServer?.starsCount) {
			return;
		}

		if (this.small && this.mcpServer.installState !== McpServerInstallState.Uninstalled) {
			return;
		}

		const parent = this.small ? this.container : dom.append(this.container, dom.$('span.rating', { tabIndex: 0 }));
		consoleObservableLogger.debug(`render(): parent → ${parent}`);
		dom.append(parent, dom.$('span' + ThemeIcon.asCSSSelector(mcpStarredIcon)));

		const ratingCountElement = dom.append(parent, dom.$('span.count', undefined, StarredWidget.getCountLabel(this.mcpServer.starsCount)));
		consoleObservableLogger.debug(`render(): ratingCountElement → ${ratingCountElement}`);
		if (!this.small) {
			ratingCountElement.style.paddingLeft = '3px';
		}
	}

	static getCountLabel(starsCount: number): string {
		if (starsCount > 1000000) {
			consoleObservableLogger.debug(`>>> Entering getCountLabel(starsCount=${starsCount})`);
			consoleObservableLogger.debug(`<<< Exiting getCountLabel(starsCount=${starsCount})`);
			return `${Math.floor(starsCount / 100000) / 10}M`;
		} else if (starsCount > 1000) {
			return `${Math.floor(starsCount / 1000)}K`;
		} else {
			return String(starsCount);
		}
	}

}

export class LicenseWidget extends McpServerWidget {

	private readonly disposables = this._register(new DisposableStore());

	constructor(
		readonly container: HTMLElement,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container})`);
		this.container.classList.add('license');
		this.render();
		this._register(toDisposable(() => this.clear()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container})`);
	}

	private clear(): void {
		this.container.innerText = '';
		this.disposables.clear();
	}

	render(): void {
		this.clear();

		if (!this.mcpServer?.license) {
			return;
		}

		const parent = dom.append(this.container, dom.$('span.license', { tabIndex: 0 }));
		dom.append(parent, dom.$('span' + ThemeIcon.asCSSSelector(mcpLicenseIcon)));

		const licenseElement = dom.append(parent, dom.$('span', undefined, this.mcpServer.license));
		consoleObservableLogger.debug(`render(): licenseElement → ${licenseElement}`);
		licenseElement.style.paddingLeft = '3px';
	}
}

export class McpServerHoverWidget extends McpServerWidget {

	private readonly hover = this._register(new MutableDisposable<IDisposable>());

	constructor(
		private readonly options: ExtensionHoverOptions,
		private readonly mcpServerStatusAction: McpServerStatusAction,
		@IHoverService private readonly hoverService: IHoverService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},mcpServerStatusAction=${mcpServerStatusAction},hoverService=${hoverService},configurationService=${configurationService})`);
	}

	render(): void {
		this.hover.value = undefined;
		if (this.mcpServer) {
			this.hover.value = this.hoverService.setupManagedHover({
				delay: this.configurationService.getValue<number>('workbench.hover.delay'),
				showHover: (options, focus) => {
					return this.hoverService.showInstantHover({
						...options,
						additionalClasses: ['extension-hover'],
						position: {
							hoverPosition: this.options.position(),
							forcePosition: true,
						},
						persistence: {
							hideOnKeyDown: true,
						}
					}, focus);
				},
				placement: 'element'
			},
				this.options.target,
				{
					markdown: () => Promise.resolve(this.getHoverMarkdown()),
					markdownNotSupportedFallback: undefined
				},
				{
					appearance: {
						showHoverHint: true
					}
				}
			);
		}
	}

	private getHoverMarkdown(): MarkdownString | undefined {
		if (!this.mcpServer) {
			consoleObservableLogger.debug('>>> Entering getHoverMarkdown()');
			consoleObservableLogger.debug('<<< Exiting getHoverMarkdown()');
			return undefined;
		}
		const markdown = new MarkdownString('', { isTrusted: false, supportThemeIcons: true });
		consoleObservableLogger.debug(`getHoverMarkdown(): markdown → ${markdown}`);

		markdown.appendMarkdown(`**${escapeMarkdownSyntaxTokens(this.mcpServer.label)}**`);
		markdown.appendText(`\n`);

		let addSeparator = false;
		consoleObservableLogger.debug(`getHoverMarkdown(): addSeparator → ${addSeparator}`);
		if (this.mcpServer.local?.scope === LocalMcpServerScope.Workspace) {
			markdown.appendMarkdown(`$(${mcpServerWorkspaceIcon.id})&nbsp;`);
			markdown.appendMarkdown(localize('workspace extension', "Workspace MCP Server"));
			addSeparator = true;
		}

		if (this.mcpServer.local?.scope === LocalMcpServerScope.RemoteUser) {
			markdown.appendMarkdown(`$(${mcpServerRemoteIcon.id})&nbsp;`);
			markdown.appendMarkdown(localize('remote user extension', "Remote MCP Server"));
			addSeparator = true;
		}

		if (this.mcpServer.installState === McpServerInstallState.Installed) {
			if (this.mcpServer.starsCount) {
				if (addSeparator) {
					markdown.appendText(`  |  `);
				}
				const starsCountLabel = StarredWidget.getCountLabel(this.mcpServer.starsCount);
				consoleObservableLogger.debug(`getHoverMarkdown(): starsCountLabel → ${starsCountLabel}`);
				markdown.appendMarkdown(`$(${mcpStarredIcon.id}) ${starsCountLabel}`);
				addSeparator = true;
			}
		}

		if (addSeparator) {
			markdown.appendText(`\n`);
		}

		if (this.mcpServer.description) {
			markdown.appendMarkdown(escapeMarkdownSyntaxTokens(this.mcpServer.description));
		}

		const extensionStatus = this.mcpServerStatusAction.status;

		if (extensionStatus.length) {

			markdown.appendMarkdown(`---`);
			markdown.appendText(`\n`);

			for (const status of extensionStatus) {
				if (status.icon) {
					markdown.appendMarkdown(`$(${status.icon.id})&nbsp;`);
				}
				markdown.appendMarkdown(status.message.value);
				markdown.appendText(`\n`);
			}

		}

		return markdown;
	}

}

export class McpServerScopeBadgeWidget extends McpServerWidget {

	private readonly badge = this._register(new MutableDisposable<ExtensionIconBadge>());
	private element: HTMLElement;

	constructor(
		readonly container: HTMLElement,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},instantiationService=${instantiationService})`);
		this.element = dom.append(this.container, dom.$(''));
		this.render();
		this._register(toDisposable(() => this.clear()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},instantiationService=${instantiationService})`);
	}

	private clear(): void {
		this.badge.value?.element.remove();
		this.badge.clear();
	}

	render(): void {
		this.clear();

		const scope = this.mcpServer?.local?.scope;

		if (!scope || scope === LocalMcpServerScope.User) {
			return;
		}

		let icon: ThemeIcon;
		switch (scope) {
			case LocalMcpServerScope.Workspace: {
				icon = mcpServerWorkspaceIcon;
				break;
			}
			case LocalMcpServerScope.RemoteUser: {
				icon = mcpServerRemoteIcon;
				break;
			}
		}

		consoleObservableLogger.debug(`render(): icon → ${icon}`);
		this.badge.value = this.instantiationService.createInstance(ExtensionIconBadge, icon, undefined);
		dom.append(this.element, this.badge.value.element);
		consoleObservableLogger.debug(`render(): markdown → ${markdown}`);
	}
}

export class McpServerStatusWidget extends McpServerWidget {

	private readonly renderDisposables = this._register(new MutableDisposable());

	private readonly _onDidRender = this._register(new Emitter<void>());
	readonly onDidRender: Event<void> = this._onDidRender.event;

	constructor(
		private readonly container: HTMLElement,
		private readonly extensionStatusAction: McpServerStatusAction,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},extensionStatusAction=${extensionStatusAction},markdownRendererService=${markdownRendererService})`);
		this.render();
		this._register(extensionStatusAction.onDidChangeStatus(() => this.render()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},extensionStatusAction=${extensionStatusAction},markdownRendererService=${markdownRendererService})`);
	}

	render(): void {
		reset(this.container);
		this.renderDisposables.value = undefined;
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`render(): disposables → ${disposables}`);
		this.renderDisposables.value = disposables;
		const extensionStatus = this.extensionStatusAction.status;
		if (extensionStatus.length) {
			const markdown = new MarkdownString('', { isTrusted: true, supportThemeIcons: true });
			for (let i = 0; i < extensionStatus.length; i++) {
				const status = extensionStatus[i];
				consoleObservableLogger.debug(`render(): status → ${status}`);
				if (status.icon) {
					markdown.appendMarkdown(`$(${status.icon.id})&nbsp;`);
				}
				markdown.appendMarkdown(status.message.value);
				if (i < extensionStatus.length - 1) {
					markdown.appendText(`\n`);
				}
			}
			const rendered = disposables.add(this.markdownRendererService.render(markdown));
			consoleObservableLogger.debug(`render(): rendered → ${rendered}`);
			dom.append(this.container, rendered.element);
		}
		this._onDidRender.fire();
	}
}

export const mcpStarredIconColor = registerColor('mcpIcon.starForeground', { light: '#DF6100', dark: '#FF8E00', hcDark: '#FF8E00', hcLight: textLinkForeground }, localize('mcpIconStarForeground', "The icon color for mcp starred."), false);

registerThemingParticipant((theme, collector) => {
	const mcpStarredIconColorValue = theme.getColor(mcpStarredIconColor);
	if (mcpStarredIconColorValue) {
		collector.addRule(`.extension-ratings .codicon-mcp-server-starred { color: ${mcpStarredIconColorValue}; }`);
		collector.addRule(`.monaco-hover.extension-hover .markdown-hover .hover-contents ${ThemeIcon.asCSSSelector(mcpStarredIcon)} { color: ${mcpStarredIconColorValue}; }`);
	}
});

