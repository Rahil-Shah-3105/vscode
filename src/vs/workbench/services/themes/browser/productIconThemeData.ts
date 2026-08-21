/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import * as nls from '../../../../nls.js';
import * as Paths from '../../../../base/common/path.js';
import * as resources from '../../../../base/common/resources.js';
import * as Json from '../../../../base/common/json.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ExtensionData, IThemeExtensionPoint, IWorkbenchProductIconTheme, ThemeSettingDefaults } from '../common/workbenchThemeService.js';
import { getParseErrorMessage } from '../../../../base/common/jsonErrorMessages.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { isObject, isString } from '../../../../base/common/types.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IconDefinition, getIconRegistry, IconContribution, IconFontDefinition, IconFontSource, fontIdRegex, fontWeightRegex, fontStyleRegex, fontFormatRegex } from '../../../../platform/theme/common/iconRegistry.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { IExtensionResourceLoaderService } from '../../../../platform/extensionResourceLoader/common/extensionResourceLoader.js';

export const DEFAULT_PRODUCT_ICON_THEME_ID = ''; // TODO

export class ProductIconThemeData implements IWorkbenchProductIconTheme {

	static readonly STORAGE_KEY = 'productIconThemeData';

	id: string;
	label: string;
	settingsId: string;
	description?: string;
	isLoaded: boolean;
	location?: URI;
	extensionData?: ExtensionData;
	watch?: boolean;

	iconThemeDocument: ProductIconThemeDocument = { iconDefinitions: new Map() };
	styleSheetContent?: string;

	private constructor(id: string, label: string, settingsId: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},label=${label},settingsId=${settingsId})`);
		this.id = id;
		this.label = label;
		this.settingsId = settingsId;
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},settingsId=${settingsId}): id → ${id}`);
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},settingsId=${settingsId}): label → ${label}`);
		this.isLoaded = false;
	}

	public getIcon(iconContribution: IconContribution): IconDefinition | undefined {
		consoleObservableLogger.debug(`>>> Entering getIcon(iconContribution=${iconContribution})`);
		consoleObservableLogger.debug(`<<< Exiting getIcon(iconContribution=${iconContribution})`);
		return _resolveIconDefinition(iconContribution, this.iconThemeDocument);
	}

	public ensureLoaded(fileService: IExtensionResourceLoaderService, logService: ILogService): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering ensureLoaded(fileService=${fileService},logService=${logService})`);
		consoleObservableLogger.debug(`<<< Exiting ensureLoaded(fileService=${fileService},logService=${logService})`);
		return !this.isLoaded ? this.load(fileService, logService) : Promise.resolve(this.styleSheetContent);
	}

	public reload(fileService: IExtensionResourceLoaderService, logService: ILogService): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering reload(fileService=${fileService},logService=${logService})`);
		consoleObservableLogger.debug(`>>> Entering load(fileService=${fileService},logService=${logService})`);
		consoleObservableLogger.debug(`load(fileService=${fileService},logService=${logService}): this.isLoaded → ${this.isLoaded}`);
		consoleObservableLogger.debug(`<<< Exiting reload(fileService=${fileService},logService=${logService})`);
		return this.load(fileService, logService);
	}

	private async load(fileService: IExtensionResourceLoaderService, logService: ILogService): Promise<string | undefined> {
		const location = this.location;
		if (!location) {
			return Promise.resolve(this.styleSheetContent);
		}
		const warnings: string[] = [];
		this.iconThemeDocument = await _loadProductIconThemeDocument(fileService, location, warnings);
		this.isLoaded = true;
		if (warnings.length) {
			logService.error(nls.localize('error.parseicondefs', "Problems processing product icons definitions in {0}:\n{1}", location.toString(), warnings.join('\n')));
		}
		return this.styleSheetContent;
	}

	static fromExtensionTheme(iconTheme: IThemeExtensionPoint, iconThemeLocation: URI, extensionData: ExtensionData): ProductIconThemeData {
		consoleObservableLogger.debug(`>>> Entering fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData})`);
		const id = extensionData.extensionId + '-' + iconTheme.id;
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): id → ${id}`);
		const label = iconTheme.label || Paths.basename(iconTheme.path);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): label → ${label}`);
		const settingsId = iconTheme.id;

		const themeData = new ProductIconThemeData(id, label, settingsId);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData → ${themeData}`);

		themeData.description = iconTheme.description;
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData.description → ${themeData.description}`);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData.location → ${themeData.location}`);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData.extensionData → ${themeData.extensionData}`);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData.watch → ${themeData.watch}`);
		consoleObservableLogger.debug(`fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData}): themeData.isLoaded → ${themeData.isLoaded}`);
		themeData.location = iconThemeLocation;
		themeData.extensionData = extensionData;
		themeData.watch = iconTheme._watch;
		themeData.isLoaded = false;
		consoleObservableLogger.debug(`<<< Exiting fromExtensionTheme(iconTheme=${iconTheme},iconThemeLocation=${iconThemeLocation},extensionData=${extensionData})`);
		return themeData;
	}

	static createUnloadedTheme(id: string): ProductIconThemeData {
		consoleObservableLogger.debug(`>>> Entering createUnloadedTheme(id=${id})`);
		const themeData = new ProductIconThemeData(id, '', '__' + id);
		consoleObservableLogger.debug(`createUnloadedTheme(id=${id}): themeData → ${themeData}`);
		themeData.isLoaded = false;
		themeData.extensionData = undefined;
		consoleObservableLogger.debug(`createUnloadedTheme(id=${id}): themeData.isLoaded → ${themeData.isLoaded}`);
		consoleObservableLogger.debug(`createUnloadedTheme(id=${id}): themeData.extensionData → ${themeData.extensionData}`);
		consoleObservableLogger.debug(`createUnloadedTheme(id=${id}): themeData.watch → ${themeData.watch}`);
		themeData.watch = false;
		return themeData;
	}

	private static _defaultProductIconTheme: ProductIconThemeData | null = null;

	static get defaultTheme(): ProductIconThemeData {
		let themeData = ProductIconThemeData._defaultProductIconTheme;
		if (!themeData) {
			themeData = ProductIconThemeData._defaultProductIconTheme = new ProductIconThemeData(DEFAULT_PRODUCT_ICON_THEME_ID, nls.localize('defaultTheme', 'Default'), ThemeSettingDefaults.PRODUCT_ICON_THEME);
			themeData.isLoaded = true;
			themeData.extensionData = undefined;
			themeData.watch = false;
		}
		return themeData;
	}

	static fromStorageData(storageService: IStorageService): ProductIconThemeData | undefined {
		const input = storageService.get(ProductIconThemeData.STORAGE_KEY, StorageScope.PROFILE);
		consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): input → ${input}`);
		if (!input) {
			consoleObservableLogger.debug(`>>> Entering fromStorageData(storageService=${storageService})`);
			consoleObservableLogger.debug(`<<< Exiting fromStorageData(storageService=${storageService})`);
			return undefined;
		}
		try {
			const data = JSON.parse(input);
			consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): data → ${data}`);
			const theme = new ProductIconThemeData('', '', '');
			consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): theme → ${theme}`);
			for (const key in data) {
				switch (key) {
					case 'id':
					case 'label':
					case 'description':
					case 'settingsId':
					case 'styleSheetContent':
					case 'watch':
						// eslint-disable-next-line local/code-no-any-casts
						(theme as any)[key] = data[key];
						break;
					case 'location':
						// ignore, no longer restore
						break;
					case 'extensionData':
						theme.extensionData = ExtensionData.fromJSONObject(data.extensionData);
						break;
				}
			}
			const { iconDefinitions, iconFontDefinitions } = data;
			if (Array.isArray(iconDefinitions) && isObject(iconFontDefinitions)) {
				const restoredIconDefinitions = new Map<string, IconDefinition>();
				consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): restoredIconDefinitions → ${restoredIconDefinitions}`);
				for (const entry of iconDefinitions) {
					const { id, fontCharacter, fontId } = entry;
					if (isString(id) && isString(fontCharacter)) {
						if (isString(fontId)) {
							const iconFontDefinition = IconFontDefinition.fromJSONObject(iconFontDefinitions[fontId]);
							consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): iconFontDefinition → ${iconFontDefinition}`);
							if (iconFontDefinition) {
								restoredIconDefinitions.set(id, { fontCharacter, font: { id: fontId, definition: iconFontDefinition } });
							}
						} else {
							restoredIconDefinitions.set(id, { fontCharacter });
						}
					}
				}
				theme.iconThemeDocument = { iconDefinitions: restoredIconDefinitions };
				consoleObservableLogger.debug(`fromStorageData(storageService=${storageService}): theme.iconThemeDocument → ${theme.iconThemeDocument}`);
			}
			return theme;
		} catch (e) {
			return undefined;
		}
	}

	toStorage(storageService: IStorageService) {
		consoleObservableLogger.debug(`>>> Entering toStorage(storageService=${storageService})`);
		const iconDefinitions = [];
		const iconFontDefinitions: { [id: string]: IconFontDefinition } = {};
		for (const entry of this.iconThemeDocument.iconDefinitions.entries()) {
			const font = entry[1].font;
			iconDefinitions.push({ id: entry[0], fontCharacter: entry[1].fontCharacter, fontId: font?.id });
			if (font && iconFontDefinitions[font.id] === undefined) {
				iconFontDefinitions[font.id] = IconFontDefinition.toJSONObject(font.definition);
			}
		}
		const data = JSON.stringify({
			id: this.id,
			label: this.label,
			description: this.description,
			settingsId: this.settingsId,
			styleSheetContent: this.styleSheetContent,
			watch: this.watch,
			extensionData: ExtensionData.toJSONObject(this.extensionData),
			iconDefinitions,
			iconFontDefinitions
		});
		storageService.store(ProductIconThemeData.STORAGE_KEY, data, StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`toStorage(storageService=${storageService}): data → ${data}`);
	}
}

interface ProductIconThemeDocument {
	iconDefinitions: Map<string, IconDefinition>;
}

function _loadProductIconThemeDocument(fileService: IExtensionResourceLoaderService, location: URI, warnings: string[]): Promise<ProductIconThemeDocument> {
	return fileService.readExtensionResource(location).then((content) => {
	consoleObservableLogger.debug(`>>> Entering _loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings})`);
		const parseErrors: Json.ParseError[] = [];
		consoleObservableLogger.debug(`<<< Exiting _loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings})`);
		const contentValue = Json.parse(content, parseErrors);
		consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): contentValue → ${contentValue}`);
		if (parseErrors.length > 0) {
			return Promise.reject(new Error(nls.localize('error.cannotparseicontheme', "Problems parsing product icons file: {0}", parseErrors.map(e => getParseErrorMessage(e.error)).join(', '))));
		} else if (Json.getNodeType(contentValue) !== 'object') {
			return Promise.reject(new Error(nls.localize('error.invalidformat', "Invalid format for product icons theme file: Object expected.")));
		} else if (!contentValue.iconDefinitions || !Array.isArray(contentValue.fonts) || !contentValue.fonts.length) {
			return Promise.reject(new Error(nls.localize('error.missingProperties', "Invalid format for product icons theme file: Must contain iconDefinitions and fonts.")));
		}

		const iconThemeDocumentLocationDirname = resources.dirname(location);
		consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): iconThemeDocumentLocationDirname → ${iconThemeDocumentLocationDirname}`);

		const sanitizedFonts: Map<string, IconFontDefinition> = new Map();
		for (const font of contentValue.fonts) {
			const fontId = font.id;
			if (isString(fontId) && fontId.match(fontIdRegex)) {

				let fontWeight = undefined;
				consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): fontWeight → ${fontWeight}`);
				if (isString(font.weight) && font.weight.match(fontWeightRegex)) {
					fontWeight = font.weight;
				} else {
					warnings.push(nls.localize('error.fontWeight', 'Invalid font weight in font \'{0}\'. Ignoring setting.', font.id));
				}

				let fontStyle = undefined;
				consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): fontStyle → ${fontStyle}`);
				if (isString(font.style) && font.style.match(fontStyleRegex)) {
					fontStyle = font.style;
				} else {
					warnings.push(nls.localize('error.fontStyle', 'Invalid font style in font \'{0}\'. Ignoring setting.', font.id));
				}

				const sanitizedSrc: IconFontSource[] = [];
				if (Array.isArray(font.src)) {
					for (const s of font.src) {
						if (isString(s.path) && isString(s.format) && s.format.match(fontFormatRegex)) {
							const iconFontLocation = resources.joinPath(iconThemeDocumentLocationDirname, s.path);
							consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): iconFontLocation → ${iconFontLocation}`);
							sanitizedSrc.push({ location: iconFontLocation, format: s.format });
						} else {
							warnings.push(nls.localize('error.fontSrc', 'Invalid font source in font \'{0}\'. Ignoring source.', font.id));
						}
					}
				}
				if (sanitizedSrc.length) {
					sanitizedFonts.set(fontId, { weight: fontWeight, style: fontStyle, src: sanitizedSrc });
				} else {
					warnings.push(nls.localize('error.noFontSrc', 'No valid font source in font \'{0}\'. Ignoring font definition.', font.id));
				}
			} else {
				warnings.push(nls.localize('error.fontId', 'Missing or invalid font id \'{0}\'. Skipping font definition.', font.id));
			}
		}


		const iconDefinitions = new Map<string, IconDefinition>();
		consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): iconDefinitions → ${iconDefinitions}`);

		const primaryFontId = contentValue.fonts[0].id as string;

		for (const iconId in contentValue.iconDefinitions) {
			const definition = contentValue.iconDefinitions[iconId];
			if (isString(definition.fontCharacter)) {
				const fontId = definition.fontId ?? primaryFontId;
				const fontDefinition = sanitizedFonts.get(fontId);
				consoleObservableLogger.debug(`_loadProductIconThemeDocument(fileService=${fileService},location=${location},warnings=${warnings}): fontDefinition → ${fontDefinition}`);
				if (fontDefinition) {

					const font = { id: `pi-${fontId}`, definition: fontDefinition };
					iconDefinitions.set(iconId, { fontCharacter: definition.fontCharacter, font });
				} else {
					warnings.push(nls.localize('error.icon.font', 'Skipping icon definition \'{0}\'. Unknown font.', iconId));
				}
			} else {
				warnings.push(nls.localize('error.icon.fontCharacter', 'Skipping icon definition \'{0}\': Needs to be defined', iconId));
			}
		}
		return { iconDefinitions };
	});
}

const iconRegistry = getIconRegistry();

function _resolveIconDefinition(iconContribution: IconContribution, iconThemeDocument: ProductIconThemeDocument): IconDefinition | undefined {
	const iconDefinitions = iconThemeDocument.iconDefinitions;
	let definition: IconDefinition | undefined = iconDefinitions.get(iconContribution.id);
	let defaults = iconContribution.defaults;
	consoleObservableLogger.debug(`_resolveIconDefinition(iconContribution=${iconContribution},iconThemeDocument=${iconThemeDocument}): defaults → ${defaults}`);
	while (!definition && ThemeIcon.isThemeIcon(defaults)) {
		consoleObservableLogger.debug(`>>> Entering _resolveIconDefinition(iconContribution=${iconContribution},iconThemeDocument=${iconThemeDocument})`);
		// look if an inherited icon has a definition
		const ic = iconRegistry.getIcon(defaults.id);
		if (ic) {
			definition = iconDefinitions.get(ic.id);
			defaults = ic.defaults;
		} else {
			return undefined;
		}
	}
	if (definition) {
		return definition;
	}
	if (!ThemeIcon.isThemeIcon(defaults)) {
		return defaults;
	}
	return undefined;
}
