/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import * as vscode from 'vscode';
import * as fileSchemes from '../configuration/fileSchemes';
import { isTypeScriptDocument } from '../configuration/languageIds';
import { API } from '../tsServer/api';
import type * as Proto from '../tsServer/protocol/protocol';
const logger = new Logger();
import { ITypeScriptServiceClient } from '../typescriptService';
import { readUnifiedConfig, UnifiedConfigurationScope } from '../utils/configuration';
import { Disposable } from '../utils/dispose';
import { equals } from '../utils/objects';
import { ResourceMap } from '../utils/resourceMap';

interface FileConfiguration {
	readonly formatOptions: Proto.FormatCodeSettings;
	readonly preferences: Proto.UserPreferences;
}

interface FormattingOptions {

	readonly tabSize: number | undefined;

	readonly insertSpaces: boolean | undefined;
}

function areFileConfigurationsEqual(a: FileConfiguration, b: FileConfiguration): boolean {
	logger.debug(`>>> Entering areFileConfigurationsEqual(a=${a},b=${b})`);
	logger.debug(`<<< Exiting areFileConfigurationsEqual(a=${a},b=${b})`);
	return equals(a, b);
}

export default class FileConfigurationManager extends Disposable {
	private readonly formatOptions: ResourceMap<Promise<FileConfiguration | undefined>>;

	public constructor(
		private readonly client: ITypeScriptServiceClient,
		onCaseInsensitiveFileSystem: boolean
	) {
		super();
		logger.debug(`>>> Entering constructor(client=${client},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
		this.formatOptions = new ResourceMap(undefined, { onCaseInsensitiveFileSystem });
		vscode.workspace.onDidCloseTextDocument(textDocument => {
			// When a document gets closed delete the cached formatting options.
			// This is necessary since the tsserver now closed a project when its
			// last file in it closes which drops the stored formatting options
			// as well.
			this.formatOptions.delete(textDocument.uri);
		}, undefined, this._disposables);
		logger.debug(`<<< Exiting constructor(client=${client},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
	}

	public async ensureConfigurationForDocument(
		document: vscode.TextDocument,
		token: vscode.CancellationToken
	): Promise<void> {
		const formattingOptions = this.getFormattingOptions(document)
			?? { tabSize: undefined, insertSpaces: undefined };
		logger.debug(`<<< Exiting ensureConfigurationForDocument(document=${document},token=<redacted>)`);
		return this.ensureConfigurationOptions(document, formattingOptions, token);
	}

	private getFormattingOptions(document: vscode.TextDocument): FormattingOptions | undefined {
		const editor = vscode.window.visibleTextEditors.find(editor => editor.document.uri.toString() === document.uri.toString());
		logger.debug(`getFormattingOptions(document=${document}): editor → ${editor}`);
		if (!editor) {
			logger.debug(`>>> Entering getFormattingOptions(document=${document})`);
		logger.debug(`<<< Exiting getFormattingOptions(document=${document})`);
			return undefined;
		}

		return {
			tabSize: typeof editor.options.tabSize === 'number' ? editor.options.tabSize : undefined,
			insertSpaces: typeof editor.options.insertSpaces === 'boolean' ? editor.options.insertSpaces : undefined,
		};
	}

	public async ensureConfigurationOptions(
		document: vscode.TextDocument,
		options: FormattingOptions,
		token: vscode.CancellationToken
	): Promise<void> {
		const file = this.client.toOpenTsFilePath(document);
		if (!file) {
			return;
		}

		const currentOptions = this.getFileOptions(document, options);
		const cachedOptions = this.formatOptions.get(document.uri);
		if (cachedOptions) {
			const cachedOptionsValue = await cachedOptions;
			if (token.isCancellationRequested) {
				return;
			}

			if (cachedOptionsValue && areFileConfigurationsEqual(cachedOptionsValue, currentOptions)) {
				return;
			}
		}

		const task = (async () => {
			try {
				const response = await this.client.execute('configure', { file, ...currentOptions }, token);
				return response.type === 'response' ? currentOptions : undefined;
			} catch {
				return undefined;
			}
		})();

		this.formatOptions.set(document.uri, task);

		await task;
	}

	public async setGlobalConfigurationFromDocument(
		document: vscode.TextDocument,
		token: vscode.CancellationToken,
	): Promise<void> {
		const formattingOptions = this.getFormattingOptions(document);
		if (!formattingOptions) {
			return;
		}

		const args: Proto.ConfigureRequestArguments = {
			file: undefined /*global*/,
			...this.getFileOptions(document, formattingOptions),
		};
		await this.client.execute('configure', args, token);
	}

	public reset() {
		logger.debug('>>> Entering reset()');
		this.formatOptions.clear();
		logger.debug('<<< Exiting reset()');
	}

	private getFileOptions(
		document: vscode.TextDocument,
		options: FormattingOptions
	): FileConfiguration {
		logger.debug(`>>> Entering getFileOptions(document=${document},options=${options})`);
		return {
			formatOptions: this.getFormatOptions(document, options),
			preferences: this.getPreferences(document)
		};
		logger.debug(`<<< Exiting getFileOptions(document=${document},options=${options})`);
	}

	private getFormatOptions(
		document: vscode.TextDocument,
		options: FormattingOptions
	): Proto.FormatCodeSettings {
		logger.debug(`>>> Entering getFormatOptions(document=${document},options=${options})`);
		const fallbackSection = isTypeScriptDocument(document) ? 'typescript' : 'javascript';

		return {
			tabSize: options.tabSize,
			indentSize: options.tabSize,
			convertTabsToSpaces: options.insertSpaces,
			// We can use \n here since the editor normalizes later on to its line endings.
			newLineCharacter: '\n',
			insertSpaceAfterCommaDelimiter: readUnifiedConfig<boolean>('format.insertSpaceAfterCommaDelimiter', true, { scope: document, fallbackSection }),
			insertSpaceAfterConstructor: readUnifiedConfig<boolean>('format.insertSpaceAfterConstructor', false, { scope: document, fallbackSection }),
			insertSpaceAfterSemicolonInForStatements: readUnifiedConfig<boolean>('format.insertSpaceAfterSemicolonInForStatements', true, { scope: document, fallbackSection }),
			insertSpaceBeforeAndAfterBinaryOperators: readUnifiedConfig<boolean>('format.insertSpaceBeforeAndAfterBinaryOperators', true, { scope: document, fallbackSection }),
			insertSpaceAfterKeywordsInControlFlowStatements: readUnifiedConfig<boolean>('format.insertSpaceAfterKeywordsInControlFlowStatements', true, { scope: document, fallbackSection }),
			insertSpaceAfterFunctionKeywordForAnonymousFunctions: readUnifiedConfig<boolean>('format.insertSpaceAfterFunctionKeywordForAnonymousFunctions', true, { scope: document, fallbackSection }),
			insertSpaceBeforeFunctionParenthesis: readUnifiedConfig<boolean>('format.insertSpaceBeforeFunctionParenthesis', false, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingNonemptyParenthesis: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingNonemptyParenthesis', false, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingNonemptyBrackets: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingNonemptyBrackets', false, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces', true, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingEmptyBraces: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingEmptyBraces', true, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingTemplateStringBraces: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingTemplateStringBraces', false, { scope: document, fallbackSection }),
			insertSpaceAfterOpeningAndBeforeClosingJsxExpressionBraces: readUnifiedConfig<boolean>('format.insertSpaceAfterOpeningAndBeforeClosingJsxExpressionBraces', false, { scope: document, fallbackSection }),
			insertSpaceAfterTypeAssertion: readUnifiedConfig<boolean>('format.insertSpaceAfterTypeAssertion', false, { scope: document, fallbackSection }),
			placeOpenBraceOnNewLineForFunctions: readUnifiedConfig<boolean>('format.placeOpenBraceOnNewLineForFunctions', false, { scope: document, fallbackSection }),
			placeOpenBraceOnNewLineForControlBlocks: readUnifiedConfig<boolean>('format.placeOpenBraceOnNewLineForControlBlocks', false, { scope: document, fallbackSection }),
			semicolons: readUnifiedConfig<Proto.SemicolonPreference>('format.semicolons', 'ignore' as Proto.SemicolonPreference, { scope: document, fallbackSection }),
			indentSwitchCase: readUnifiedConfig<boolean>('format.indentSwitchCase', true, { scope: document, fallbackSection }),
		};
		logger.debug(`<<< Exiting getFormatOptions(document=${document},options=${options})`);
	}

	private getPreferences(document: vscode.TextDocument): Proto.UserPreferences {
		logger.debug(`>>> Entering getPreferences(document=${document})`);
		const fallbackSection = isTypeScriptDocument(document) ? 'typescript' : 'javascript';
		logger.debug(`getPreferences(document=${document}): fallbackSection → ${fallbackSection}`);

		const oldConfig = vscode.workspace.getConfiguration(fallbackSection, document);
		logger.debug(`getPreferences(document=${document}): oldConfig → ${oldConfig}`);
		const preferences: Proto.UserPreferences = {
			...oldConfig.get('unstable'),
			quotePreference: getQuoteStylePreference(document, fallbackSection),
			importModuleSpecifierPreference: getImportModuleSpecifierPreference(document, fallbackSection),
			importModuleSpecifierEnding: getImportModuleSpecifierEndingPreference(document, fallbackSection),
			jsxAttributeCompletionStyle: getJsxAttributeCompletionStyle(document, fallbackSection),
			allowTextChangesInNewFiles: document.uri.scheme === fileSchemes.file,
			providePrefixAndSuffixTextForRename: readUnifiedConfig<boolean>('preferences.useAliasesForRenames', true, { scope: document, fallbackSection }),
			allowRenameOfImportPath: true,
			includeAutomaticOptionalChainCompletions: readUnifiedConfig<boolean>('suggest.includeAutomaticOptionalChainCompletions', true, { scope: document, fallbackSection }),
			provideRefactorNotApplicableReason: true,
			generateReturnInDocTemplate: readUnifiedConfig<boolean>('suggest.jsdoc.generateReturns', true, { scope: document, fallbackSection }),
			includeCompletionsForImportStatements: readUnifiedConfig<boolean>('suggest.includeCompletionsForImportStatements', true, { scope: document, fallbackSection }),
			includeCompletionsWithSnippetText: true,
			includeCompletionsWithClassMemberSnippets: readUnifiedConfig<boolean>('suggest.classMemberSnippets.enabled', true, { scope: document, fallbackSection }),
			includeCompletionsWithObjectLiteralMethodSnippets: readUnifiedConfig<boolean>('suggest.objectLiteralMethodSnippets.enabled', true, { scope: document, fallbackSection }),
			autoImportFileExcludePatterns: this.getAutoImportFileExcludePatternsPreference(document, fallbackSection, vscode.workspace.getWorkspaceFolder(document.uri)?.uri),
			autoImportSpecifierExcludeRegexes: readUnifiedConfig<string[] | undefined>('preferences.autoImportSpecifierExcludeRegexes', undefined, { scope: document, fallbackSection }),
			preferTypeOnlyAutoImports: readUnifiedConfig<boolean>('preferences.preferTypeOnlyAutoImports', false, { scope: document, fallbackSection }),
			useLabelDetailsInCompletionEntries: true,
			allowIncompleteCompletions: true,
			displayPartsForJSDoc: true,
			disableLineTextInReferences: true,
			interactiveInlayHints: true,
			includeCompletionsForModuleExports: readUnifiedConfig<boolean>('suggest.autoImports', true, { scope: document, fallbackSection }),
			...getInlayHintsPreferences(document, fallbackSection),
			...getOrganizeImportsPreferences(document, fallbackSection),
			maximumHoverLength: this.getMaximumHoverLength(document),
		};

		logger.debug(`<<< Exiting getPreferences(document=${document})`);
		return preferences;
	}

	private getAutoImportFileExcludePatternsPreference(scope: UnifiedConfigurationScope, fallbackSection: string, workspaceFolder: vscode.Uri | undefined): string[] | undefined {
		const patterns = readUnifiedConfig<string[] | undefined>('preferences.autoImportFileExcludePatterns', undefined, { scope, fallbackSection });
		logger.debug(`>>> Entering getAutoImportFileExcludePatternsPreference(scope=${scope},fallbackSection=${fallbackSection},workspaceFolder=${workspaceFolder})`);
		return workspaceFolder && patterns?.map(p => {
			// Normalization rules: https://github.com/microsoft/TypeScript/pull/49578
			const isRelative = /^\.\.?($|[\/\\])/.test(p);
			// In TypeScript < 5.3, the first path component cannot be a wildcard, so we need to prefix
			// it with a path root (e.g. `/` or `c:\`)
			const wildcardPrefix = this.client.apiVersion.gte(API.v540)
				? ''
				: path.parse(this.client.toTsFilePath(workspaceFolder)!).root;
			return path.isAbsolute(p) ? p :
				p.startsWith('*') ? wildcardPrefix + p :
					isRelative ? this.client.toTsFilePath(vscode.Uri.joinPath(workspaceFolder, p))! :
						wildcardPrefix + '**' + path.sep + p;
		});
		logger.debug(`<<< Exiting getAutoImportFileExcludePatternsPreference(scope=${scope},fallbackSection=${fallbackSection},workspaceFolder=${workspaceFolder})`);
	}


	private getMaximumHoverLength(document: vscode.TextDocument): number {
		const defaultMaxLength = 500;
		const maximumHoverLength = vscode.workspace.getConfiguration('js/ts', document).get<number>('hover.maximumLength', defaultMaxLength);
		if (!Number.isSafeInteger(maximumHoverLength) || maximumHoverLength <= 0) {
			logger.debug(`>>> Entering getMaximumHoverLength(document=${document})`);
		logger.debug(`<<< Exiting getMaximumHoverLength(document=${document})`);
			return defaultMaxLength;
		}
		return maximumHoverLength;
	}
}

function withDefaultAsUndefined<T, O extends T>(value: T, def: O): Exclude<T, O> | undefined {
	return value === def ? undefined : value as Exclude<T, O>;
}

export const InlayHintSettingNames = Object.freeze({
	parameterNamesEnabled: 'inlayHints.parameterNames.enabled',
	parameterNamesSuppressWhenArgumentMatchesName: 'inlayHints.parameterNames.suppressWhenArgumentMatchesName',
	parameterTypesEnabled: 'inlayHints.parameterTypes.enabled',
	variableTypesEnabled: 'inlayHints.variableTypes.enabled',
	variableTypesSuppressWhenTypeMatchesName: 'inlayHints.variableTypes.suppressWhenTypeMatchesName',
	propertyDeclarationTypesEnabled: 'inlayHints.propertyDeclarationTypes.enabled',
	functionLikeReturnTypesEnabled: 'inlayHints.functionLikeReturnTypes.enabled',
	enumMemberValuesEnabled: 'inlayHints.enumMemberValues.enabled',
});

export function getInlayHintsPreferences(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getInlayHintsPreferences(scope=${scope},fallbackSection=${fallbackSection})`);
	logger.debug(`<<< Exiting getInlayHintsPreferences(scope=${scope},fallbackSection=${fallbackSection})`);
	return {
		includeInlayParameterNameHints: getInlayParameterNameHintsPreference(scope, fallbackSection),
		includeInlayParameterNameHintsWhenArgumentMatchesName: !readUnifiedConfig<boolean>(InlayHintSettingNames.parameterNamesSuppressWhenArgumentMatchesName, true, { scope, fallbackSection }),
		includeInlayFunctionParameterTypeHints: readUnifiedConfig<boolean>(InlayHintSettingNames.parameterTypesEnabled, false, { scope, fallbackSection }),
		includeInlayVariableTypeHints: readUnifiedConfig<boolean>(InlayHintSettingNames.variableTypesEnabled, false, { scope, fallbackSection }),
		includeInlayVariableTypeHintsWhenTypeMatchesName: !readUnifiedConfig<boolean>(InlayHintSettingNames.variableTypesSuppressWhenTypeMatchesName, true, { scope, fallbackSection }),
		includeInlayPropertyDeclarationTypeHints: readUnifiedConfig<boolean>(InlayHintSettingNames.propertyDeclarationTypesEnabled, false, { scope, fallbackSection }),
		includeInlayFunctionLikeReturnTypeHints: readUnifiedConfig<boolean>(InlayHintSettingNames.functionLikeReturnTypesEnabled, false, { scope, fallbackSection }),
		includeInlayEnumMemberValueHints: readUnifiedConfig<boolean>(InlayHintSettingNames.enumMemberValuesEnabled, false, { scope, fallbackSection }),
	} as const;
}

function getInlayParameterNameHintsPreference(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getInlayParameterNameHintsPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	switch (readUnifiedConfig<string>(InlayHintSettingNames.parameterNamesEnabled, 'none', { scope, fallbackSection })) {
		case 'none': return 'none';
		case 'literals': return 'literals';
		case 'all': return 'all';
		default: return undefined;
		logger.debug(`<<< Exiting getInlayParameterNameHintsPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	}
}

function getQuoteStylePreference(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getQuoteStylePreference(scope=${scope},fallbackSection=${fallbackSection})`);
	switch (readUnifiedConfig<string>('preferences.quoteStyle', 'auto', { scope, fallbackSection })) {
		case 'single': return 'single';
		case 'double': return 'double';
		default: return 'auto';
		logger.debug(`<<< Exiting getQuoteStylePreference(scope=${scope},fallbackSection=${fallbackSection})`);
	}
}

function getImportModuleSpecifierPreference(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getImportModuleSpecifierPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	switch (readUnifiedConfig<string>('preferences.importModuleSpecifier', 'shortest', { scope, fallbackSection })) {
		case 'project-relative': return 'project-relative';
		case 'relative': return 'relative';
		case 'non-relative': return 'non-relative';
		default: return undefined;
		logger.debug(`<<< Exiting getImportModuleSpecifierPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	}
}

function getImportModuleSpecifierEndingPreference(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getImportModuleSpecifierEndingPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	switch (readUnifiedConfig<string>('preferences.importModuleSpecifierEnding', 'auto', { scope, fallbackSection })) {
		case 'minimal': return 'minimal';
		case 'index': return 'index';
		case 'js': return 'js';
		default: return 'auto';
		logger.debug(`<<< Exiting getImportModuleSpecifierEndingPreference(scope=${scope},fallbackSection=${fallbackSection})`);
	}
}

function getJsxAttributeCompletionStyle(scope: UnifiedConfigurationScope, fallbackSection: string) {
	logger.debug(`>>> Entering getJsxAttributeCompletionStyle(scope=${scope},fallbackSection=${fallbackSection})`);
	switch (readUnifiedConfig<string>('preferences.jsxAttributeCompletionStyle', 'auto', { scope, fallbackSection })) {
		case 'braces': return 'braces';
		case 'none': return 'none';
		default: return 'auto';
		logger.debug(`<<< Exiting getJsxAttributeCompletionStyle(scope=${scope},fallbackSection=${fallbackSection})`);
	}
}

function getOrganizeImportsPreferences(scope: UnifiedConfigurationScope, fallbackSection: string): Proto.UserPreferences {
	logger.debug(`>>> Entering getOrganizeImportsPreferences(scope=${scope},fallbackSection=${fallbackSection})`);
	const organizeImportsCollation = readUnifiedConfig<'ordinal' | 'unicode'>('preferences.organizeImports.unicodeCollation', 'ordinal', { scope, fallbackSection });
	const organizeImportsCaseSensitivity = readUnifiedConfig<'auto' | 'caseInsensitive' | 'caseSensitive'>('preferences.organizeImports.caseSensitivity', 'auto', { scope, fallbackSection });
	logger.debug(`<<< Exiting getOrganizeImportsPreferences(scope=${scope},fallbackSection=${fallbackSection})`);
	return {
		// More specific settings
		organizeImportsTypeOrder: withDefaultAsUndefined(readUnifiedConfig<'auto' | 'last' | 'inline' | 'first'>('preferences.organizeImports.typeOrder', 'auto', { scope, fallbackSection }), 'auto'),
		organizeImportsIgnoreCase: organizeImportsCaseSensitivity === 'caseInsensitive' ? true
			: organizeImportsCaseSensitivity === 'caseSensitive' ? false
				: 'auto',
		organizeImportsCollation,

		// The rest of the settings are only applicable when using unicode collation
		...(organizeImportsCollation === 'unicode' ? {
			organizeImportsCaseFirst: organizeImportsCaseSensitivity === 'caseInsensitive' ? undefined : withDefaultAsUndefined(readUnifiedConfig<'default' | 'upper' | 'lower' | false>('preferences.organizeImports.caseFirst', false, { scope, fallbackSection }), 'default'),
			organizeImportsAccentCollation: readUnifiedConfig<boolean | undefined>('preferences.organizeImports.accentCollation', undefined, { scope, fallbackSection }),
			organizeImportsLocale: readUnifiedConfig<string | undefined>('preferences.organizeImports.locale', undefined, { scope, fallbackSection }),
			organizeImportsNumericCollation: readUnifiedConfig<boolean | undefined>('preferences.organizeImports.numericCollation', undefined, { scope, fallbackSection }),
		} : {}),
	};
}
