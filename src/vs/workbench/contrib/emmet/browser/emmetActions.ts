consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorAction, ServicesAccessor, IActionOptions } from '../../../../editor/browser/editorExtensions.js';
import { grammarsExtPoint, ITMSyntaxExtensionPoint } from '../../../services/textMate/common/TMGrammars.js';
import { IExtensionService, ExtensionPointContribution } from '../../../services/extensions/common/extensions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';

interface ModeScopeMap {
	[key: string]: string;
}

export interface IGrammarContributions {
	getGrammar(mode: string): string;
}

class GrammarContributions implements IGrammarContributions {

	private static _grammars: ModeScopeMap = {};

	constructor(contributions: ExtensionPointContribution<ITMSyntaxExtensionPoint[]>[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(contributions=${contributions})`);
		if (!Object.keys(GrammarContributions._grammars).length) {
			this.fillModeScopeMap(contributions);
			consoleObservableLogger.debug(`<<< Exiting constructor(contributions=${contributions})`);
		}
	}

	private fillModeScopeMap(contributions: ExtensionPointContribution<ITMSyntaxExtensionPoint[]>[]) {
		consoleObservableLogger.debug(`>>> Entering fillModeScopeMap(contributions=${contributions})`);
		contributions.forEach((contribution) => {
			contribution.value.forEach((grammar) => {
				if (grammar.language && grammar.scopeName) {
					GrammarContributions._grammars[grammar.language] = grammar.scopeName;
					consoleObservableLogger.debug(`<<< Exiting fillModeScopeMap(contributions=${contributions})`);
				}
			});
		});
	}

	public getGrammar(mode: string): string {
		consoleObservableLogger.debug(`>>> Entering getGrammar(mode=${mode})`);
		consoleObservableLogger.debug(`<<< Exiting getGrammar(mode=${mode})`);
		return GrammarContributions._grammars[mode];
	}
}

type IEmmetActionOptions = IActionOptions & {
	actionName: string;
};

export abstract class EmmetEditorAction extends EditorAction {

	protected emmetActionName: string;

	constructor(opts: IEmmetActionOptions) {
		super(opts);
		consoleObservableLogger.debug(`>>> Entering constructor(opts=${opts})`);
		this.emmetActionName = opts.actionName;
		consoleObservableLogger.debug(`constructor(opts=${opts}): this.emmetActionName → ${this.emmetActionName}`);
	}

	private static readonly emmetSupportedModes = ['html', 'css', 'xml', 'xsl', 'haml', 'jade', 'jsx', 'slim', 'scss', 'sass', 'less', 'stylus', 'styl', 'svg'];

	private _lastGrammarContributions: Promise<GrammarContributions> | null = null;
	private _lastExtensionService: IExtensionService | null = null;
	private _withGrammarContributions(extensionService: IExtensionService): Promise<GrammarContributions | null> {
		if (this._lastExtensionService !== extensionService) {
			consoleObservableLogger.debug(`>>> Entering _withGrammarContributions(extensionService=${extensionService})`);
			this._lastExtensionService = extensionService;
			this._lastGrammarContributions = extensionService.readExtensionPointContributions(grammarsExtPoint).then((contributions) => {
				consoleObservableLogger.debug(`_withGrammarContributions(extensionService=${extensionService}): this._lastExtensionService → ${this._lastExtensionService}`);
				return new GrammarContributions(contributions);
			});
		}
		return this._lastGrammarContributions || Promise.resolve(null);
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
		const extensionService = accessor.get(IExtensionService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): extensionService → ${extensionService}`);
		const commandService = accessor.get(ICommandService);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): commandService → ${commandService}`);

		return this._withGrammarContributions(extensionService).then((grammarContributions) => {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);

			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			if (this.id === 'editor.emmet.action.expandAbbreviation' && grammarContributions) {
				return commandService.executeCommand<void>('emmet.expandAbbreviation', EmmetEditorAction.getLanguage(editor, grammarContributions));
			}

			return undefined;
		});

	}

	public static getLanguage(editor: ICodeEditor, grammars: IGrammarContributions) {
		consoleObservableLogger.debug(`>>> Entering getLanguage(editor=${editor},grammars=${grammars})`);
		const model = editor.getModel();
		const selection = editor.getSelection();
		consoleObservableLogger.debug(`getLanguage(editor=${editor},grammars=${grammars}): model → ${model}`);
		consoleObservableLogger.debug(`getLanguage(editor=${editor},grammars=${grammars}): selection → ${selection}`);

		if (!model || !selection) {
			return null;
		}

		const position = selection.getStartPosition();
		consoleObservableLogger.debug(`getLanguage(editor=${editor},grammars=${grammars}): position → ${position}`);
		model.tokenization.tokenizeIfCheap(position.lineNumber);
		const languageId = model.getLanguageIdAtPosition(position.lineNumber, position.column);
		consoleObservableLogger.debug(`getLanguage(editor=${editor},grammars=${grammars}): languageId → ${languageId}`);
		const syntax = languageId.split('.').pop();
		consoleObservableLogger.debug(`getLanguage(editor=${editor},grammars=${grammars}): syntax → ${syntax}`);

		if (!syntax) {
			return null;
		}

		const checkParentMode = (): string => {
			consoleObservableLogger.debug('>>> Entering checkParentMode()');
			const languageGrammar = grammars.getGrammar(syntax);
			if (!languageGrammar) {
				consoleObservableLogger.debug(`checkParentMode(): languageGrammar → ${languageGrammar}`);
				return syntax;
			}
			const languages = languageGrammar.split('.');
			if (languages.length < 2) {
				return syntax;
			}
			for (let i = 1; i < languages.length; i++) {
				const language = languages[languages.length - i];
				if (this.emmetSupportedModes.indexOf(language) !== -1) {
					return language;
				}
			}
			consoleObservableLogger.debug(`checkParentMode(): languages → ${languages}`);
		consoleObservableLogger.debug(`<<< Exiting getLanguage(editor=${editor},grammars=${grammars})`);
			return syntax;
		};

		return {
			language: syntax,
			parentMode: checkParentMode()
		};
	}


}
