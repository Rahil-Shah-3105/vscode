consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { Language, LANGUAGE_DEFAULT } from '../../../../base/common/platform.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { ILanguagePackItem } from '../../../../platform/languagePacks/common/languagePacks.js';
import { IActiveLanguagePackService, ILocaleService } from '../common/locale.js';
import { IHostService } from '../../host/browser/host.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IExtensionGalleryService } from '../../../../platform/extensionManagement/common/extensionManagement.js';
import { ILogService } from '../../../../platform/log/common/log.js';

const localeStorage = new class LocaleStorage {

	private static readonly LOCAL_STORAGE_LOCALE_KEY = 'vscode.nls.locale';
	private static readonly LOCAL_STORAGE_EXTENSION_ID_KEY = 'vscode.nls.languagePackExtensionId';

	setLocale(locale: string): void {
		consoleObservableLogger.debug(`>>> Entering setLocale(locale=${locale})`);
		localStorage.setItem(LocaleStorage.LOCAL_STORAGE_LOCALE_KEY, locale);
		this.doSetLocaleToCookie(locale);
		consoleObservableLogger.debug(`<<< Exiting setLocale(locale=${locale})`);
	}

	private doSetLocaleToCookie(locale: string): void {
		consoleObservableLogger.debug(`>>> Entering doSetLocaleToCookie(locale=${locale})`);
		consoleObservableLogger.debug(`doSetLocaleToCookie(locale=${locale}): document.cookie → ${document.cookie}`);
		document.cookie = `${LocaleStorage.LOCAL_STORAGE_LOCALE_KEY}=${locale};path=/;max-age=3153600000`;
	}

	clearLocale(): void {
		consoleObservableLogger.debug('>>> Entering clearLocale()');
		localStorage.removeItem(LocaleStorage.LOCAL_STORAGE_LOCALE_KEY);
		this.doClearLocaleToCookie();
		consoleObservableLogger.debug('<<< Exiting clearLocale()');
	}

	private doClearLocaleToCookie(): void {
		consoleObservableLogger.debug('>>> Entering doClearLocaleToCookie()');
		consoleObservableLogger.debug(`doClearLocaleToCookie(): document.cookie → ${document.cookie}`);
		document.cookie = `${LocaleStorage.LOCAL_STORAGE_LOCALE_KEY}=;path=/;max-age=0`;
	}

	setExtensionId(extensionId: string): void {
		consoleObservableLogger.debug(`>>> Entering setExtensionId(extensionId=${extensionId})`);
		localStorage.setItem(LocaleStorage.LOCAL_STORAGE_EXTENSION_ID_KEY, extensionId);
		consoleObservableLogger.debug(`<<< Exiting setExtensionId(extensionId=${extensionId})`);
	}

	getExtensionId(): string | null {
		consoleObservableLogger.debug('>>> Entering getExtensionId()');
		consoleObservableLogger.debug('<<< Exiting getExtensionId()');
		return localStorage.getItem(LocaleStorage.LOCAL_STORAGE_EXTENSION_ID_KEY);
	}

	clearExtensionId(): void {
		consoleObservableLogger.debug('>>> Entering clearExtensionId()');
		localStorage.removeItem(LocaleStorage.LOCAL_STORAGE_EXTENSION_ID_KEY);
		consoleObservableLogger.debug('<<< Exiting clearExtensionId()');
	}
};

export class WebLocaleService implements ILocaleService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IDialogService private readonly dialogService: IDialogService,
		@IHostService private readonly hostService: IHostService,
		@IProductService private readonly productService: IProductService
	) { }

	async setLocale(languagePackItem: ILanguagePackItem, _skipDialog = false): Promise<void> {
		const locale = languagePackItem.id;
		if (locale === Language.value() || (!locale && Language.value() === navigator.language.toLowerCase())) {
			return;
		}
		if (locale) {
			localeStorage.setLocale(locale);
			if (languagePackItem.extensionId) {
				localeStorage.setExtensionId(languagePackItem.extensionId);
			}
		} else {
			localeStorage.clearLocale();
			localeStorage.clearExtensionId();
		}

		const restartDialog = await this.dialogService.confirm({
			type: 'info',
			message: localize('relaunchDisplayLanguageMessage', "To change the display language, {0} needs to reload", this.productService.nameLong),
			detail: localize('relaunchDisplayLanguageDetail', "Press the reload button to refresh the page and set the display language to {0}.", languagePackItem.label),
			primaryButton: localize({ key: 'reload', comment: ['&& denotes a mnemonic character'] }, "&&Reload"),
		});

		consoleObservableLogger.debug(`setLocale(languagePackItem=${languagePackItem},_skipDialog=${_skipDialog}): restartDialog → ${restartDialog}`);
		if (restartDialog.confirmed) {
			this.hostService.restart();
		}
	}

	async clearLocalePreference(): Promise<void> {
		localeStorage.clearLocale();
		localeStorage.clearExtensionId();

		if (Language.value() === navigator.language.toLowerCase()) {
			consoleObservableLogger.debug('>>> Entering clearLocalePreference()');
			consoleObservableLogger.debug('<<< Exiting clearLocalePreference()');
			return;
		}

		const restartDialog = await this.dialogService.confirm({
			type: 'info',
			message: localize('clearDisplayLanguageMessage', "To change the display language, {0} needs to reload", this.productService.nameLong),
			detail: localize('clearDisplayLanguageDetail', "Press the reload button to refresh the page and use your browser's language."),
			primaryButton: localize({ key: 'reload', comment: ['&& denotes a mnemonic character'] }, "&&Reload"),
		});

		consoleObservableLogger.debug(`clearLocalePreference(): restartDialog → ${restartDialog}`);
		if (restartDialog.confirmed) {
			this.hostService.restart();
		}
	}
}

class WebActiveLanguagePackService implements IActiveLanguagePackService {
	_serviceBrand: undefined;

	constructor(
		@IExtensionGalleryService private readonly galleryService: IExtensionGalleryService,
		@ILogService private readonly logService: ILogService
	) { }

	async getExtensionIdProvidingCurrentLocale(): Promise<string | undefined> {
		const language = Language.value();
		consoleObservableLogger.debug(`getExtensionIdProvidingCurrentLocale(): language → ${language}`);
		consoleObservableLogger.debug('>>> Entering getExtensionIdProvidingCurrentLocale()');
		if (language === LANGUAGE_DEFAULT) {
			return undefined;
		}
		const extensionId = localeStorage.getExtensionId();
		consoleObservableLogger.debug(`getExtensionIdProvidingCurrentLocale(): extensionId → ${extensionId}`);
		if (extensionId) {
			return extensionId;
		}

		if (!this.galleryService.isEnabled()) {
			return undefined;
		}

		try {
			const tagResult = await this.galleryService.query({ text: `tag:lp-${language}` }, CancellationToken.None);
			consoleObservableLogger.debug(`getExtensionIdProvidingCurrentLocale(): tagResult → ${tagResult}`);

			// Only install extensions that are published by Microsoft and start with vscode-language-pack for extra certainty
			const extensionToInstall = tagResult.firstPage.find(e => e.publisher === 'MS-CEINTL' && e.name.startsWith('vscode-language-pack'));
			consoleObservableLogger.debug(`getExtensionIdProvidingCurrentLocale(): extensionToInstall → ${extensionToInstall}`);
			if (extensionToInstall) {
				localeStorage.setExtensionId(extensionToInstall.identifier.id);
				return extensionToInstall.identifier.id;
			}

			// TODO: If a non-Microsoft language pack is installed, we should prompt the user asking if they want to install that.
			// Since no such language packs exist yet, we can wait until that happens to implement this.
		} catch (e) {
			consoleObservableLogger.error('Exception in getExtensionIdProvidingCurrentLocale():', (e as Error).message, e);
			// Best effort
			this.logService.error(e);
		}

		consoleObservableLogger.debug('<<< Exiting getExtensionIdProvidingCurrentLocale()');
		return undefined;
	}
}

registerSingleton(ILocaleService, WebLocaleService, InstantiationType.Delayed);
registerSingleton(IActiveLanguagePackService, WebActiveLanguagePackService, InstantiationType.Delayed);
