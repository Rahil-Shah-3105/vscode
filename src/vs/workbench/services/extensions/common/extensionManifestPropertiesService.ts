consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IExtensionManifest, ExtensionUntrustedWorkspaceSupportType, ExtensionVirtualWorkspaceSupportType, IExtensionIdentifier, ALL_EXTENSION_KINDS, ExtensionIdentifierMap, IExtensionContributions } from '../../../../platform/extensions/common/extensions.js';
import { ExtensionKind } from '../../../../platform/environment/common/environment.js';
import { ExtensionsRegistry } from './extensionsRegistry.js';
import { getGalleryExtensionId } from '../../../../platform/extensionManagement/common/extensionManagementUtil.js';
import { isNonEmptyArray } from '../../../../base/common/arrays.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ExtensionUntrustedWorkspaceSupport } from '../../../../base/common/product.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { WORKSPACE_TRUST_EXTENSION_SUPPORT } from '../../workspaces/common/workspaceTrust.js';
import { isBoolean } from '../../../../base/common/types.js';
import { IWorkspaceTrustEnablementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { isWeb } from '../../../../base/common/platform.js';

export const IExtensionManifestPropertiesService = createDecorator<IExtensionManifestPropertiesService>('extensionManifestPropertiesService');

export const EXTENSIONS_SUPPORT_AGENTS_WINDOW = 'extensions.supportAgentsWindow';

const SESSIONS_WINDOW_ALLOWED_CONTRIBUTION_POINTS: ReadonlySet<keyof IExtensionContributions> = new Set([
	'themes',
	'iconThemes',
	'productIconThemes',
	'colors',
	'keybindings',
	'jsonValidation',
	'jsonValidationRegistry',
	'localizations',
	'grammars',
	'languages',
]);

export interface IExtensionManifestPropertiesService {
	readonly _serviceBrand: undefined;

	prefersExecuteOnUI(manifest: IExtensionManifest): boolean;
	prefersExecuteOnWorkspace(manifest: IExtensionManifest): boolean;
	prefersExecuteOnWeb(manifest: IExtensionManifest): boolean;

	canExecuteOnUI(manifest: IExtensionManifest): boolean;
	canExecuteOnWorkspace(manifest: IExtensionManifest): boolean;
	canExecuteOnWeb(manifest: IExtensionManifest): boolean;
	canExecuteOnSessionsWindow(manifest: IExtensionManifest): boolean;

	getExtensionKind(manifest: IExtensionManifest): ExtensionKind[];
	getUserConfiguredExtensionKind(extensionIdentifier: IExtensionIdentifier): ExtensionKind[] | undefined;
	getExtensionUntrustedWorkspaceSupportType(manifest: IExtensionManifest): ExtensionUntrustedWorkspaceSupportType;
	getExtensionVirtualWorkspaceSupportType(manifest: IExtensionManifest): ExtensionVirtualWorkspaceSupportType;
}

export class ExtensionManifestPropertiesService extends Disposable implements IExtensionManifestPropertiesService {

	readonly _serviceBrand: undefined;

	private _extensionPointExtensionKindsMap: Map<string, ExtensionKind[]> | null = null;
	private _productExtensionKindsMap: ExtensionIdentifierMap<ExtensionKind[]> | null = null;
	private _configuredExtensionKindsMap: ExtensionIdentifierMap<ExtensionKind | ExtensionKind[]> | null = null;

	private _productVirtualWorkspaceSupportMap: ExtensionIdentifierMap<{ default?: boolean; override?: boolean }> | null = null;
	private _configuredVirtualWorkspaceSupportMap: ExtensionIdentifierMap<boolean> | null = null;
	private _configuredSessionsWindowSupportMap: ExtensionIdentifierMap<boolean> | null = null;

	private readonly _configuredExtensionWorkspaceTrustRequestMap: ExtensionIdentifierMap<{ supported: ExtensionUntrustedWorkspaceSupportType; version?: string }>;
	private readonly _productExtensionWorkspaceTrustRequestMap: Map<string, ExtensionUntrustedWorkspaceSupport>;

	constructor(
		@IProductService private readonly productService: IProductService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkspaceTrustEnablementService private readonly workspaceTrustEnablementService: IWorkspaceTrustEnablementService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Workspace trust request type (settings.json)
		this._configuredExtensionWorkspaceTrustRequestMap = new ExtensionIdentifierMap<{ supported: ExtensionUntrustedWorkspaceSupportType; version?: string }>();
		const configuredExtensionWorkspaceTrustRequests = configurationService.inspect<{ [key: string]: { supported: ExtensionUntrustedWorkspaceSupportType; version?: string } }>(WORKSPACE_TRUST_EXTENSION_SUPPORT).userValue || {};
		for (const id of Object.keys(configuredExtensionWorkspaceTrustRequests)) {
			consoleObservableLogger.debug(`constructor(productService=${productService},configurationService=${configurationService},workspaceTrustEnablementService=${workspaceTrustEnablementService},logService=${logService}): configuredExtensionWorkspaceTrustRequests → ${configuredExtensionWorkspaceTrustRequests}`);
			this._configuredExtensionWorkspaceTrustRequestMap.set(id, configuredExtensionWorkspaceTrustRequests[id]);
		}

		// Workspace trust request type (product.json)
		this._productExtensionWorkspaceTrustRequestMap = new Map<string, ExtensionUntrustedWorkspaceSupport>();
		if (productService.extensionUntrustedWorkspaceSupport) {
			for (const id of Object.keys(productService.extensionUntrustedWorkspaceSupport)) {
				this._productExtensionWorkspaceTrustRequestMap.set(id, productService.extensionUntrustedWorkspaceSupport[id]);
			}
		}
	}

	canExecuteOnSessionsWindow(manifest: IExtensionManifest): boolean {
		const configuredSessionsWindowSupport = this.getConfiguredSessionsWindowSupport(manifest);
		consoleObservableLogger.debug(`canExecuteOnSessionsWindow(manifest=${manifest}): configuredSessionsWindowSupport → ${configuredSessionsWindowSupport}`);
		if (configuredSessionsWindowSupport !== undefined) {
			consoleObservableLogger.debug(`>>> Entering canExecuteOnSessionsWindow(manifest=${manifest})`);
			consoleObservableLogger.debug(`<<< Exiting canExecuteOnSessionsWindow(manifest=${manifest})`);
			return configuredSessionsWindowSupport;
		}

		// In the sessions window only extensions that have no code are currently allowed to run
		if (manifest.main || manifest.browser) {
			return false;
		}

		// Only allow extensions that contribute to themes and other declarative, non-executing contribution points
		const contributionPoints = Object.keys(manifest.contributes || {}) as Array<keyof IExtensionContributions>;
		consoleObservableLogger.debug(`canExecuteOnSessionsWindow(manifest=${manifest}): contributionPoints → ${contributionPoints}`);
		return contributionPoints.every(point => SESSIONS_WINDOW_ALLOWED_CONTRIBUTION_POINTS.has(point));
	}

	prefersExecuteOnUI(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering prefersExecuteOnUI(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`prefersExecuteOnUI(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting prefersExecuteOnUI(manifest=${manifest})`);
		return (extensionKind.length > 0 && extensionKind[0] === 'ui');
	}

	prefersExecuteOnWorkspace(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering prefersExecuteOnWorkspace(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`prefersExecuteOnWorkspace(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting prefersExecuteOnWorkspace(manifest=${manifest})`);
		return (extensionKind.length > 0 && extensionKind[0] === 'workspace');
	}

	prefersExecuteOnWeb(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering prefersExecuteOnWeb(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`prefersExecuteOnWeb(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting prefersExecuteOnWeb(manifest=${manifest})`);
		return (extensionKind.length > 0 && extensionKind[0] === 'web');
	}

	canExecuteOnUI(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering canExecuteOnUI(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`canExecuteOnUI(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting canExecuteOnUI(manifest=${manifest})`);
		return extensionKind.some(kind => kind === 'ui');
	}

	canExecuteOnWorkspace(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering canExecuteOnWorkspace(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`canExecuteOnWorkspace(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting canExecuteOnWorkspace(manifest=${manifest})`);
		return extensionKind.some(kind => kind === 'workspace');
	}

	canExecuteOnWeb(manifest: IExtensionManifest): boolean {
		consoleObservableLogger.debug(`>>> Entering canExecuteOnWeb(manifest=${manifest})`);
		const extensionKind = this.getExtensionKind(manifest);
		consoleObservableLogger.debug(`canExecuteOnWeb(manifest=${manifest}): extensionKind → ${extensionKind}`);
		consoleObservableLogger.debug(`<<< Exiting canExecuteOnWeb(manifest=${manifest})`);
		return extensionKind.some(kind => kind === 'web');
	}

	getExtensionKind(manifest: IExtensionManifest): ExtensionKind[] {
		const deducedExtensionKind = this.deduceExtensionKind(manifest);
		consoleObservableLogger.debug(`getExtensionKind(manifest=${manifest}): deducedExtensionKind → ${deducedExtensionKind}`);
		const configuredExtensionKind = this.getConfiguredExtensionKind(manifest);
		consoleObservableLogger.debug(`getExtensionKind(manifest=${manifest}): configuredExtensionKind → ${configuredExtensionKind}`);

		if (configuredExtensionKind && configuredExtensionKind.length > 0) {
			consoleObservableLogger.debug(`>>> Entering getExtensionKind(manifest=${manifest})`);
			const result: ExtensionKind[] = [];
			for (const extensionKind of configuredExtensionKind) {
				if (extensionKind !== '-web') {
					result.push(extensionKind);
				}
			}

			// If opted out from web without specifying other extension kinds then default to ui, workspace
			if (configuredExtensionKind.includes('-web') && !result.length) {
				result.push('ui');
				result.push('workspace');
			}

			// Add web kind if not opted out from web and can run in web
			if (isWeb && !configuredExtensionKind.includes('-web') && !configuredExtensionKind.includes('web') && deducedExtensionKind.includes('web')) {
				result.push('web');
			consoleObservableLogger.debug(`<<< Exiting getExtensionKind(manifest=${manifest})`);
			}

			return result;
		}

		return deducedExtensionKind;
	}

	getUserConfiguredExtensionKind(extensionIdentifier: IExtensionIdentifier): ExtensionKind[] | undefined {
		if (this._configuredExtensionKindsMap === null) {
			consoleObservableLogger.debug(`>>> Entering getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier})`);
			const configuredExtensionKindsMap = new ExtensionIdentifierMap<ExtensionKind | ExtensionKind[]>();
			const configuredExtensionKinds = this.configurationService.getValue<{ [key: string]: ExtensionKind | ExtensionKind[] }>('remote.extensionKind') || {};
			consoleObservableLogger.debug(`getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier}): configuredExtensionKindsMap → ${configuredExtensionKindsMap}`);
			consoleObservableLogger.debug(`getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier}): configuredExtensionKinds → ${configuredExtensionKinds}`);
			for (const id of Object.keys(configuredExtensionKinds)) {
				configuredExtensionKindsMap.set(id, configuredExtensionKinds[id]);
			}
			consoleObservableLogger.debug(`<<< Exiting getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier})`);
			this._configuredExtensionKindsMap = configuredExtensionKindsMap;
		}

		consoleObservableLogger.debug(`getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier}): this._configuredExtensionKindsMap → ${this._configuredExtensionKindsMap}`);
		const userConfiguredExtensionKind = this._configuredExtensionKindsMap.get(extensionIdentifier.id);
		consoleObservableLogger.debug(`getUserConfiguredExtensionKind(extensionIdentifier=${extensionIdentifier}): userConfiguredExtensionKind → ${userConfiguredExtensionKind}`);
		return userConfiguredExtensionKind ? this.toArray(userConfiguredExtensionKind) : undefined;
	}

	getExtensionUntrustedWorkspaceSupportType(manifest: IExtensionManifest): ExtensionUntrustedWorkspaceSupportType {
		// Workspace trust feature is disabled, or extension has no entry point
		if (!this.workspaceTrustEnablementService.isWorkspaceTrustEnabled() || !manifest.main) {
			consoleObservableLogger.debug(`>>> Entering getExtensionUntrustedWorkspaceSupportType(manifest=${manifest})`);
			consoleObservableLogger.debug(`<<< Exiting getExtensionUntrustedWorkspaceSupportType(manifest=${manifest})`);
			return true;
		}

		// Get extension workspace trust requirements from settings.json
		const configuredWorkspaceTrustRequest = this.getConfiguredExtensionWorkspaceTrustRequest(manifest);
		consoleObservableLogger.debug(`getExtensionUntrustedWorkspaceSupportType(manifest=${manifest}): configuredWorkspaceTrustRequest → ${configuredWorkspaceTrustRequest}`);

		// Get extension workspace trust requirements from product.json
		const productWorkspaceTrustRequest = this.getProductExtensionWorkspaceTrustRequest(manifest);
		consoleObservableLogger.debug(`getExtensionUntrustedWorkspaceSupportType(manifest=${manifest}): productWorkspaceTrustRequest → ${productWorkspaceTrustRequest}`);

		// Use settings.json override value if it exists
		if (configuredWorkspaceTrustRequest !== undefined) {
			return configuredWorkspaceTrustRequest;
		}

		// Use product.json override value if it exists
		if (productWorkspaceTrustRequest?.override !== undefined) {
			return productWorkspaceTrustRequest.override;
		}

		// Use extension manifest value if it exists
		if (manifest.capabilities?.untrustedWorkspaces?.supported !== undefined) {
			return manifest.capabilities.untrustedWorkspaces.supported;
		}

		// Use product.json default value if it exists
		if (productWorkspaceTrustRequest?.default !== undefined) {
			return productWorkspaceTrustRequest.default;
		}

		return false;
	}

	getExtensionVirtualWorkspaceSupportType(manifest: IExtensionManifest): ExtensionVirtualWorkspaceSupportType {
		// check user configured
		const userConfiguredVirtualWorkspaceSupport = this.getConfiguredVirtualWorkspaceSupport(manifest);
		consoleObservableLogger.debug(`getExtensionVirtualWorkspaceSupportType(manifest=${manifest}): userConfiguredVirtualWorkspaceSupport → ${userConfiguredVirtualWorkspaceSupport}`);
		if (userConfiguredVirtualWorkspaceSupport !== undefined) {
			consoleObservableLogger.debug(`>>> Entering getExtensionVirtualWorkspaceSupportType(manifest=${manifest})`);
			consoleObservableLogger.debug(`<<< Exiting getExtensionVirtualWorkspaceSupportType(manifest=${manifest})`);
			return userConfiguredVirtualWorkspaceSupport;
		}

		const productConfiguredWorkspaceSchemes = this.getProductVirtualWorkspaceSupport(manifest);
		consoleObservableLogger.debug(`getExtensionVirtualWorkspaceSupportType(manifest=${manifest}): productConfiguredWorkspaceSchemes → ${productConfiguredWorkspaceSchemes}`);

		// check override from product
		if (productConfiguredWorkspaceSchemes?.override !== undefined) {
			return productConfiguredWorkspaceSchemes.override;
		}

		// check the manifest
		const virtualWorkspaces = manifest.capabilities?.virtualWorkspaces;
		if (isBoolean(virtualWorkspaces)) {
			return virtualWorkspaces;
		} else if (virtualWorkspaces) {
			const supported = virtualWorkspaces.supported;
			if (isBoolean(supported) || supported === 'limited') {
				return supported;
			}
		}

		// check default from product
		if (productConfiguredWorkspaceSchemes?.default !== undefined) {
			return productConfiguredWorkspaceSchemes.default;
		}

		// Default - supports virtual workspace
		return true;
	}

	private deduceExtensionKind(manifest: IExtensionManifest): ExtensionKind[] {
		// Not an UI extension if it has main
		if (manifest.main) {
			consoleObservableLogger.debug(`>>> Entering deduceExtensionKind(manifest=${manifest})`);
			if (manifest.browser) {
				return isWeb ? ['workspace', 'web'] : ['workspace'];
			}
			consoleObservableLogger.debug(`<<< Exiting deduceExtensionKind(manifest=${manifest})`);
			return ['workspace'];
		}

		if (manifest.browser) {
			return ['web'];
		}

		let result = [...ALL_EXTENSION_KINDS];
		consoleObservableLogger.debug(`deduceExtensionKind(manifest=${manifest}): result → ${result}`);

		if (isNonEmptyArray(manifest.extensionPack) || isNonEmptyArray(manifest.extensionDependencies)) {
			// Extension pack defaults to [workspace, web] in web and only [workspace] in desktop
			result = isWeb ? ['workspace', 'web'] : ['workspace'];
		}

		if (manifest.contributes) {
			for (const contribution of Object.keys(manifest.contributes)) {
				const supportedExtensionKinds = this.getSupportedExtensionKindsForExtensionPoint(contribution);
				consoleObservableLogger.debug(`deduceExtensionKind(manifest=${manifest}): supportedExtensionKinds → ${supportedExtensionKinds}`);
				if (supportedExtensionKinds.length) {
					result = result.filter(extensionKind => supportedExtensionKinds.includes(extensionKind));
				}
			}
		}

		if (!result.length) {
			this.logService.warn('Cannot deduce extensionKind for extension', getGalleryExtensionId(manifest.publisher, manifest.name));
		}

		return result;
	}

	private getSupportedExtensionKindsForExtensionPoint(extensionPoint: string): ExtensionKind[] {
		if (this._extensionPointExtensionKindsMap === null) {
			consoleObservableLogger.debug(`>>> Entering getSupportedExtensionKindsForExtensionPoint(extensionPoint=${extensionPoint})`);
			const extensionPointExtensionKindsMap = new Map<string, ExtensionKind[]>();
			ExtensionsRegistry.getExtensionPoints().forEach(e => extensionPointExtensionKindsMap.set(e.name, e.defaultExtensionKind || [] /* supports all */));
			consoleObservableLogger.debug(`getSupportedExtensionKindsForExtensionPoint(extensionPoint=${extensionPoint}): extensionPointExtensionKindsMap → ${extensionPointExtensionKindsMap}`);
			consoleObservableLogger.debug(`<<< Exiting getSupportedExtensionKindsForExtensionPoint(extensionPoint=${extensionPoint})`);
			this._extensionPointExtensionKindsMap = extensionPointExtensionKindsMap;
		}

		consoleObservableLogger.debug(`getSupportedExtensionKindsForExtensionPoint(extensionPoint=${extensionPoint}): this._extensionPointExtensionKindsMap → ${this._extensionPointExtensionKindsMap}`);
		let extensionPointExtensionKind = this._extensionPointExtensionKindsMap.get(extensionPoint);
		consoleObservableLogger.debug(`getSupportedExtensionKindsForExtensionPoint(extensionPoint=${extensionPoint}): extensionPointExtensionKind → ${extensionPointExtensionKind}`);
		if (extensionPointExtensionKind) {
			return extensionPointExtensionKind;
		}

		extensionPointExtensionKind = this.productService.extensionPointExtensionKind ? this.productService.extensionPointExtensionKind[extensionPoint] : undefined;
		if (extensionPointExtensionKind) {
			return extensionPointExtensionKind;
		}

		/* Unknown extension point */
		return isWeb ? ['workspace', 'web'] : ['workspace'];
	}

	private getConfiguredExtensionKind(manifest: IExtensionManifest): (ExtensionKind | '-web')[] | null {
		const extensionIdentifier = { id: getGalleryExtensionId(manifest.publisher, manifest.name) };
		consoleObservableLogger.debug(`getConfiguredExtensionKind(manifest=${manifest}): extensionIdentifier → ${extensionIdentifier}`);

		// check in config
		let result: ExtensionKind | ExtensionKind[] | undefined = this.getUserConfiguredExtensionKind(extensionIdentifier);
		if (typeof result !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering getConfiguredExtensionKind(manifest=${manifest})`);
			consoleObservableLogger.debug(`<<< Exiting getConfiguredExtensionKind(manifest=${manifest})`);
			return this.toArray(result);
		}

		// check product.json
		result = this.getProductExtensionKind(manifest);
		if (typeof result !== 'undefined') {
			return result;
		}

		// check the manifest itself
		result = manifest.extensionKind;
		if (typeof result !== 'undefined') {
			result = this.toArray(result);
			return result.filter(r => ['ui', 'workspace'].includes(r));
		}

		return null;
	}

	private getProductExtensionKind(manifest: IExtensionManifest): ExtensionKind[] | undefined {
		if (this._productExtensionKindsMap === null) {
			consoleObservableLogger.debug(`>>> Entering getProductExtensionKind(manifest=${manifest})`);
			const productExtensionKindsMap = new ExtensionIdentifierMap<ExtensionKind[]>();
			if (this.productService.extensionKind) {
				consoleObservableLogger.debug(`getProductExtensionKind(manifest=${manifest}): productExtensionKindsMap → ${productExtensionKindsMap}`);
				for (const id of Object.keys(this.productService.extensionKind)) {
					productExtensionKindsMap.set(id, this.productService.extensionKind[id]);
				}
			}
			consoleObservableLogger.debug(`<<< Exiting getProductExtensionKind(manifest=${manifest})`);
			this._productExtensionKindsMap = productExtensionKindsMap;
		}

		consoleObservableLogger.debug(`getProductExtensionKind(manifest=${manifest}): this._productExtensionKindsMap → ${this._productExtensionKindsMap}`);
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getProductExtensionKind(manifest=${manifest}): extensionId → ${extensionId}`);
		return this._productExtensionKindsMap.get(extensionId);
	}

	private getProductVirtualWorkspaceSupport(manifest: IExtensionManifest): { default?: boolean; override?: boolean } | undefined {
		if (this._productVirtualWorkspaceSupportMap === null) {
			consoleObservableLogger.debug(`>>> Entering getProductVirtualWorkspaceSupport(manifest=${manifest})`);
			const productWorkspaceSchemesMap = new ExtensionIdentifierMap<{ default?: boolean; override?: boolean }>();
			if (this.productService.extensionVirtualWorkspacesSupport) {
				consoleObservableLogger.debug(`getProductVirtualWorkspaceSupport(manifest=${manifest}): productWorkspaceSchemesMap → ${productWorkspaceSchemesMap}`);
				for (const id of Object.keys(this.productService.extensionVirtualWorkspacesSupport)) {
					productWorkspaceSchemesMap.set(id, this.productService.extensionVirtualWorkspacesSupport[id]);
				}
			}
			consoleObservableLogger.debug(`<<< Exiting getProductVirtualWorkspaceSupport(manifest=${manifest})`);
			this._productVirtualWorkspaceSupportMap = productWorkspaceSchemesMap;
		}

		consoleObservableLogger.debug(`getProductVirtualWorkspaceSupport(manifest=${manifest}): this._productVirtualWorkspaceSupportMap → ${this._productVirtualWorkspaceSupportMap}`);
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getProductVirtualWorkspaceSupport(manifest=${manifest}): extensionId → ${extensionId}`);
		return this._productVirtualWorkspaceSupportMap.get(extensionId);
	}

	private getConfiguredVirtualWorkspaceSupport(manifest: IExtensionManifest): boolean | undefined {
		if (this._configuredVirtualWorkspaceSupportMap === null) {
			consoleObservableLogger.debug(`>>> Entering getConfiguredVirtualWorkspaceSupport(manifest=${manifest})`);
			const configuredWorkspaceSchemesMap = new ExtensionIdentifierMap<boolean>();
			const configuredWorkspaceSchemes = this.configurationService.getValue<{ [key: string]: boolean }>('extensions.supportVirtualWorkspaces') || {};
			consoleObservableLogger.debug(`getConfiguredVirtualWorkspaceSupport(manifest=${manifest}): configuredWorkspaceSchemesMap → ${configuredWorkspaceSchemesMap}`);
			consoleObservableLogger.debug(`getConfiguredVirtualWorkspaceSupport(manifest=${manifest}): configuredWorkspaceSchemes → ${configuredWorkspaceSchemes}`);
			for (const id of Object.keys(configuredWorkspaceSchemes)) {
				if (configuredWorkspaceSchemes[id] !== undefined) {
					configuredWorkspaceSchemesMap.set(id, configuredWorkspaceSchemes[id]);
				}
			}
			consoleObservableLogger.debug(`<<< Exiting getConfiguredVirtualWorkspaceSupport(manifest=${manifest})`);
			this._configuredVirtualWorkspaceSupportMap = configuredWorkspaceSchemesMap;
		}

		consoleObservableLogger.debug(`getConfiguredVirtualWorkspaceSupport(manifest=${manifest}): this._configuredVirtualWorkspaceSupportMap → ${this._configuredVirtualWorkspaceSupportMap}`);
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getConfiguredVirtualWorkspaceSupport(manifest=${manifest}): extensionId → ${extensionId}`);
		return this._configuredVirtualWorkspaceSupportMap.get(extensionId);
	}

	private getConfiguredSessionsWindowSupport(manifest: IExtensionManifest): boolean | undefined {
		if (this._configuredSessionsWindowSupportMap === null) {
			consoleObservableLogger.debug(`>>> Entering getConfiguredSessionsWindowSupport(manifest=${manifest})`);
			const configuredSessionsWindowSupportMap = new ExtensionIdentifierMap<boolean>();
			const configuredSessionsWindowSupport = this.configurationService.getValue<{ [key: string]: boolean }>(EXTENSIONS_SUPPORT_AGENTS_WINDOW) || {};
			consoleObservableLogger.debug(`getConfiguredSessionsWindowSupport(manifest=${manifest}): configuredSessionsWindowSupportMap → ${configuredSessionsWindowSupportMap}`);
			consoleObservableLogger.debug(`getConfiguredSessionsWindowSupport(manifest=${manifest}): configuredSessionsWindowSupport → ${configuredSessionsWindowSupport}`);
			for (const id of Object.keys(configuredSessionsWindowSupport)) {
				if (configuredSessionsWindowSupport[id] !== undefined) {
					configuredSessionsWindowSupportMap.set(id, configuredSessionsWindowSupport[id]);
				}
			}
			consoleObservableLogger.debug(`<<< Exiting getConfiguredSessionsWindowSupport(manifest=${manifest})`);
			this._configuredSessionsWindowSupportMap = configuredSessionsWindowSupportMap;
		}

		consoleObservableLogger.debug(`getConfiguredSessionsWindowSupport(manifest=${manifest}): this._configuredSessionsWindowSupportMap → ${this._configuredSessionsWindowSupportMap}`);
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getConfiguredSessionsWindowSupport(manifest=${manifest}): extensionId → ${extensionId}`);
		return this._configuredSessionsWindowSupportMap.get(extensionId);
	}

	private getConfiguredExtensionWorkspaceTrustRequest(manifest: IExtensionManifest): ExtensionUntrustedWorkspaceSupportType | undefined {
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getConfiguredExtensionWorkspaceTrustRequest(manifest=${manifest}): extensionId → ${extensionId}`);
		const extensionWorkspaceTrustRequest = this._configuredExtensionWorkspaceTrustRequestMap.get(extensionId);
		consoleObservableLogger.debug(`getConfiguredExtensionWorkspaceTrustRequest(manifest=${manifest}): extensionWorkspaceTrustRequest → ${extensionWorkspaceTrustRequest}`);

		if (extensionWorkspaceTrustRequest && (extensionWorkspaceTrustRequest.version === undefined || extensionWorkspaceTrustRequest.version === manifest.version)) {
			consoleObservableLogger.debug(`>>> Entering getConfiguredExtensionWorkspaceTrustRequest(manifest=${manifest})`);
		consoleObservableLogger.debug(`<<< Exiting getConfiguredExtensionWorkspaceTrustRequest(manifest=${manifest})`);
			return extensionWorkspaceTrustRequest.supported;
		}

		return undefined;
	}

	private getProductExtensionWorkspaceTrustRequest(manifest: IExtensionManifest): ExtensionUntrustedWorkspaceSupport | undefined {
		consoleObservableLogger.debug(`>>> Entering getProductExtensionWorkspaceTrustRequest(manifest=${manifest})`);
		const extensionId = getGalleryExtensionId(manifest.publisher, manifest.name);
		consoleObservableLogger.debug(`getProductExtensionWorkspaceTrustRequest(manifest=${manifest}): extensionId → ${extensionId}`);
		consoleObservableLogger.debug(`<<< Exiting getProductExtensionWorkspaceTrustRequest(manifest=${manifest})`);
		return this._productExtensionWorkspaceTrustRequestMap.get(extensionId);
	}

	private toArray(extensionKind: ExtensionKind | ExtensionKind[]): ExtensionKind[] {
		if (Array.isArray(extensionKind)) {
			consoleObservableLogger.debug(`>>> Entering toArray(extensionKind=${extensionKind})`);
		consoleObservableLogger.debug(`<<< Exiting toArray(extensionKind=${extensionKind})`);
			return extensionKind;
		}
		return extensionKind === 'ui' ? ['ui', 'workspace'] : [extensionKind];
	}
}

registerSingleton(IExtensionManifestPropertiesService, ExtensionManifestPropertiesService, InstantiationType.Delayed);
