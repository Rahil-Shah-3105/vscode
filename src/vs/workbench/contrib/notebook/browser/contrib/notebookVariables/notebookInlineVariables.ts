consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../../../base/common/cancellation.js';
import { onUnexpectedExternalError } from '../../../../../../base/common/errors.js';
import { Event } from '../../../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../../base/common/map.js';
import { isEqual } from '../../../../../../base/common/resources.js';
import { format } from '../../../../../../base/common/strings.js';
import { Position } from '../../../../../../editor/common/core/position.js';
import { Range } from '../../../../../../editor/common/core/range.js';
import { StandardTokenType } from '../../../../../../editor/common/encodedTokenAttributes.js';
import { InlineValueContext, InlineValueText, InlineValueVariableLookup } from '../../../../../../editor/common/languages.js';
import { IModelDeltaDecoration, ITextModel } from '../../../../../../editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../../../editor/common/services/languageFeatures.js';
import { localize } from '../../../../../../nls.js';
import { registerAction2 } from '../../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { createInlineValueDecoration } from '../../../../debug/browser/debugEditorContribution.js';
import { IDebugService, State } from '../../../../debug/common/debug.js';
import { NotebookSetting } from '../../../common/notebookCommon.js';
import { ICellExecutionStateChangedEvent, INotebookExecutionStateService, NotebookExecutionType } from '../../../common/notebookExecutionStateService.js';
import { INotebookKernelService, VariablesResult } from '../../../common/notebookKernelService.js';
import { INotebookActionContext, NotebookAction } from '../../controller/coreActions.js';
import { ICellViewModel, INotebookEditor, INotebookEditorContribution } from '../../notebookBrowser.js';
import { registerNotebookContribution } from '../../notebookEditorExtensions.js';

class InlineSegment {
	constructor(public column: number, public text: string) {
	consoleObservableLogger.debug(`>>> Entering constructor(number=${number},string=${string})`);
	}
}

export class NotebookInlineVariablesController extends Disposable implements INotebookEditorContribution {

	static readonly id: string = 'notebook.inlineVariablesController';

	private cellDecorationIds = new Map<ICellViewModel, string[]>();
	private cellContentListeners = new ResourceMap<IDisposable>();

	private currentCancellationTokenSources = new ResourceMap<CancellationTokenSource>();

	private static readonly MAX_CELL_LINES = 5000; // Skip extremely large cells

	constructor(
		private readonly notebookEditor: INotebookEditor,
		@INotebookKernelService private readonly notebookKernelService: INotebookKernelService,
		@INotebookExecutionStateService private readonly notebookExecutionStateService: INotebookExecutionStateService,
		@ILanguageFeaturesService private readonly languageFeaturesService: ILanguageFeaturesService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IDebugService private readonly debugService: IDebugService,
	) {
		super();

		this._register(this.notebookExecutionStateService.onDidChangeExecution(async e => {
			const inlineValuesSetting = this.configurationService.getValue<'on' | 'auto' | 'off'>(NotebookSetting.notebookInlineValues);
			consoleObservableLogger.debug(`constructor(notebookEditor=${notebookEditor},notebookKernelService=${notebookKernelService},notebookExecutionStateService=${notebookExecutionStateService},languageFeaturesService=${languageFeaturesService},configurationService=${configurationService},debugService=${debugService}): inlineValuesSetting → ${inlineValuesSetting}`);
			if (inlineValuesSetting === 'off') {
				return;
			}

			if (e.type === NotebookExecutionType.cell) {
				await this.updateInlineVariables(e);
			}
		}));

		this._register(Event.runAndSubscribe(this.configurationService.onDidChangeConfiguration, e => {
			if (!e || e.affectsConfiguration(NotebookSetting.notebookInlineValues)) {
				if (this.configurationService.getValue<'on' | 'auto' | 'off'>(NotebookSetting.notebookInlineValues) === 'off') {
					this.clearNotebookInlineDecorations();
					consoleObservableLogger.debug(`<<< Exiting constructor(notebookEditor=${notebookEditor},notebookKernelService=${notebookKernelService},notebookExecutionStateService=${notebookExecutionStateService},languageFeaturesService=${languageFeaturesService},configurationService=${configurationService},debugService=${debugService})`);
				}
			}
		}));
	}

	private async updateInlineVariables(event: ICellExecutionStateChangedEvent): Promise<void> {
		if (event.changed) { // undefined -> execution was completed, so return on all else. no code should execute until we know it's an execution completion
			return;
		}

		const cell = this.notebookEditor.getCellByHandle(event.cellHandle);
		consoleObservableLogger.debug(`updateInlineVariables(event=${event}): cell → ${cell}`);
		if (!cell) {
			consoleObservableLogger.debug(`>>> Entering updateInlineVariables(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting updateInlineVariables(event=${event})`);
			return;
		}

		// Cancel any ongoing request in this cell
		const existingSource = this.currentCancellationTokenSources.get(cell.uri);
		consoleObservableLogger.debug(`updateInlineVariables(event=${event}): existingSource → ${existingSource}`);
		if (existingSource) {
			existingSource.cancel();
		}

		// Create a new CancellationTokenSource for the new request per cell
		this.currentCancellationTokenSources.set(cell.uri, new CancellationTokenSource());
		const token = this.currentCancellationTokenSources.get(cell.uri)!.token;

		if (this.debugService.state !== State.Inactive) {
			this._clearNotebookInlineDecorations();
			return;
		}

		if (!this.notebookEditor.textModel?.uri || !isEqual(this.notebookEditor.textModel.uri, event.notebook)) {
			return;
		}

		const model = await cell.resolveTextModel();
		consoleObservableLogger.debug(`updateInlineVariables(event=${event}): model → ${model}`);
		if (!model) {
			return;
		}

		const inlineValuesSetting = this.configurationService.getValue<'on' | 'auto' | 'off'>(NotebookSetting.notebookInlineValues);
		consoleObservableLogger.debug(`updateInlineVariables(event=${event}): inlineValuesSetting → ${inlineValuesSetting}`);
		const hasInlineValueProvider = this.languageFeaturesService.inlineValuesProvider.has(model);
		consoleObservableLogger.debug(`updateInlineVariables(event=${event}): hasInlineValueProvider → ${hasInlineValueProvider}`);

		// Skip if setting is off or if auto and no provider is registered
		if (inlineValuesSetting === 'off' || (inlineValuesSetting === 'auto' && !hasInlineValueProvider)) {
			return;
		}

		this.clearCellInlineDecorations(cell);

		const inlineDecorations: IModelDeltaDecoration[] = [];

		if (hasInlineValueProvider) {
			// use extension based provider, borrowed from https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/browser/debugEditorContribution.ts#L679
			const lastLine = model.getLineCount();
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lastLine → ${lastLine}`);
			const lastColumn = model.getLineMaxColumn(lastLine);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lastColumn → ${lastColumn}`);
			const ctx: InlineValueContext = {
				frameId: 0, // ignored, we won't have a stack from since not in a debug session
				stoppedLocation: new Range(lastLine, lastColumn, lastLine, lastColumn) // executing cell by cell, so "stopped" location would just be the end of document
			};

			const providers = this.languageFeaturesService.inlineValuesProvider.ordered(model).reverse();
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): providers → ${providers}`);
			const lineDecorations = new Map<number, InlineSegment[]>();

			const fullCellRange = new Range(1, 1, lastLine, lastColumn);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): fullCellRange → ${fullCellRange}`);

			const promises = providers.flatMap(provider => Promise.resolve(provider.provideInlineValues(model, fullCellRange, ctx, token)).then(async (result) => {
				if (!result) {
					return;
				}

				const notebook = this.notebookEditor.textModel;
				if (!notebook) {
					return;
				}

				const kernel = this.notebookKernelService.getMatchingKernel(notebook);
				const kernelVars: VariablesResult[] = [];
				if (result.some(iv => iv.type === 'variable')) { // if anyone will need a lookup, get vars now to avoid needing to do it multiple times
					if (!this.notebookEditor.hasModel()) {
						return; // should not happen, a cell will be executed
					}
					const variables = kernel.selected?.provideVariables(event.notebook, undefined, 'named', 0, token);
					if (variables) {
						for await (const v of variables) {
							consoleObservableLogger.debug(`>>> Entering await(variables=${variables})`);
							kernelVars.push(v);
							consoleObservableLogger.debug(`<<< Exiting await(variables=${variables})`);
						}
					}
				}

				for (const iv of result) {
					let text: string | undefined = undefined;
					switch (iv.type) {
						case 'text':
							text = (iv as InlineValueText).text;
							break;
						case 'variable': {
							const name = (iv as InlineValueVariableLookup).variableName;
							if (!name) {
								consoleObservableLogger.debug(`updateInlineVariables(event=${event}): name → ${name}`);
								continue; // skip to next var, no valid name to lookup with
							}
							const value = kernelVars.find(v => v.name === name)?.value;
							if (!value) {
								consoleObservableLogger.debug(`updateInlineVariables(event=${event}): value → ${value}`);
								continue;
							}
							text = format('{0} = {1}', name, value);
							break;
						}
						case 'expression': {
							continue; // no active debug session, so evaluate would break
						}
					}

					if (text) {
						const line = iv.range.startLineNumber;
						let lineSegments = lineDecorations.get(line);
						if (!lineSegments) {
							lineSegments = [];
							lineDecorations.set(line, lineSegments);
						}
						if (!lineSegments.some(iv => iv.text === text)) { // de-dupe
							lineSegments.push(new InlineSegment(iv.range.startColumn, text));
						}
					}
				}
			}, err => {
				onUnexpectedExternalError(err);
			}));

			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): promises → ${promises}`);
			await Promise.all(promises);

			// sort line segments and concatenate them into a decoration
			lineDecorations.forEach((segments, line) => {
				if (segments.length > 0) {
					segments.sort((a, b) => a.column - b.column);
					const text = segments.map(s => s.text).join(', ');
					const editorWidth = cell.layoutInfo.editorWidth;
					const fontInfo = cell.layoutInfo.fontInfo;
					if (fontInfo && cell.textModel) {
						const base = Math.floor((editorWidth - 50) / fontInfo.typicalHalfwidthCharacterWidth);
						const lineLength = cell.textModel.getLineLength(line);
						const available = Math.max(0, base - lineLength);
						inlineDecorations.push(...createInlineValueDecoration(line, text, 'nb', undefined, available));
					} else {
						inlineDecorations.push(...createInlineValueDecoration(line, text, 'nb'));
					}
				}
			});

		} else if (inlineValuesSetting === 'on') { // fallback approach only when setting is 'on'
			if (!this.notebookEditor.hasModel()) {
				return; // should not happen, a cell will be executed
			}
			const kernel = this.notebookKernelService.getMatchingKernel(this.notebookEditor.textModel);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): kernel → ${kernel}`);
			const variables = kernel?.selected?.provideVariables(event.notebook, undefined, 'named', 0, token);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): variables → ${variables}`);
			if (!variables) {
				return;
			}

			const vars: VariablesResult[] = [];
			for await (const v of variables) {
				vars.push(v);
			}
			const varNames: string[] = vars.map(v => v.name);

			const document = cell.textModel;
			if (!document) {
				return;
			}

			// Skip processing for extremely large cells
			if (document.getLineCount() > NotebookInlineVariablesController.MAX_CELL_LINES) {
				return;
			}

			const processedVars = new Set<string>();
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): processedVars → ${processedVars}`);

			// Get both function ranges and comment ranges
			const functionRanges = this.getFunctionRanges(document);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): functionRanges → ${functionRanges}`);
			const commentedRanges = this.getCommentedRanges(document);
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): commentedRanges → ${commentedRanges}`);
			const ignoredRanges = [...functionRanges, ...commentedRanges];
			const lineDecorations = new Map<number, InlineSegment[]>();
			consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lineDecorations → ${lineDecorations}`);

			// For each variable name found in the kernel results
			for (const varName of varNames) {
				if (processedVars.has(varName)) {
					continue;
				}

				// Look for variable usage globally - using word boundaries to ensure exact matches
				const regex = new RegExp(`\\b${varName}\\b(?!\\w)`, 'g');
				consoleObservableLogger.debug(`updateInlineVariables(event=${event}): regex → ${regex}`);
				let lastMatchOutsideIgnored: { line: number; column: number } | null = null;
				let foundMatch = false;
				consoleObservableLogger.debug(`updateInlineVariables(event=${event}): foundMatch → ${foundMatch}`);

				// Scan lines in reverse to find last occurrence first
				const lines = document.getValue().split('\n');
				consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lines → ${lines}`);
				for (let lineNumber = lines.length - 1; lineNumber >= 0; lineNumber--) {
					const line = lines[lineNumber];
					let match: RegExpExecArray | null;

					while ((match = regex.exec(line)) !== null) {
						const startIndex = match.index;
						const pos = new Position(lineNumber + 1, startIndex + 1);
						consoleObservableLogger.debug(`updateInlineVariables(event=${event}): pos → ${pos}`);

						// Check if this position is in any ignored range (function or comment)
						if (!this.isPositionInRanges(pos, ignoredRanges)) {
							lastMatchOutsideIgnored = {
								line: lineNumber + 1,
								column: startIndex + 1
							};
							foundMatch = true;
							break; // Take first match in reverse order (which is last chronologically)
						}
					}

					if (foundMatch) {
						break; // We found our last valid occurrence, no need to check earlier lines
					}
				}

				if (lastMatchOutsideIgnored) {
					const inlineVal = varName + ' = ' + vars.find(v => v.name === varName)?.value;
					consoleObservableLogger.debug(`updateInlineVariables(event=${event}): inlineVal → ${inlineVal}`);

					let lineSegments = lineDecorations.get(lastMatchOutsideIgnored.line);
					consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lineSegments → ${lineSegments}`);
					if (!lineSegments) {
						lineSegments = [];
						lineDecorations.set(lastMatchOutsideIgnored.line, lineSegments);
					}
					if (!lineSegments.some(iv => iv.text === inlineVal)) { // de-dupe
						lineSegments.push(new InlineSegment(lastMatchOutsideIgnored.column, inlineVal));
					}
				}

				processedVars.add(varName);
			}

			// sort line segments and concatenate them into a decoration
			lineDecorations.forEach((segments, line) => {
				if (segments.length > 0) {
					segments.sort((a, b) => a.column - b.column);
					const text = segments.map(s => s.text).join(', ');
					consoleObservableLogger.debug(`updateInlineVariables(event=${event}): text → ${text}`);
					const editorWidth = cell.layoutInfo.editorWidth;
					const fontInfo = cell.layoutInfo.fontInfo;
					if (fontInfo && cell.textModel) {
						const base = Math.floor((editorWidth - 50) / fontInfo.typicalHalfwidthCharacterWidth);
						consoleObservableLogger.debug(`updateInlineVariables(event=${event}): base → ${base}`);
						const lineLength = cell.textModel.getLineLength(line);
						consoleObservableLogger.debug(`updateInlineVariables(event=${event}): lineLength → ${lineLength}`);
						const available = Math.max(0, base - lineLength);
						consoleObservableLogger.debug(`updateInlineVariables(event=${event}): available → ${available}`);
						inlineDecorations.push(...createInlineValueDecoration(line, text, 'nb', undefined, available));
					} else {
						inlineDecorations.push(...createInlineValueDecoration(line, text, 'nb'));
					}
				}
			});
		}

		if (inlineDecorations.length > 0) {
			this.updateCellInlineDecorations(cell, inlineDecorations);
			this.initCellContentListener(cell);
		}
	}

	private getFunctionRanges(document: ITextModel): Range[] {
		consoleObservableLogger.debug(`>>> Entering getFunctionRanges(document=${document})`);
		consoleObservableLogger.debug(`<<< Exiting getFunctionRanges(document=${document})`);
		return document.getLanguageId() === 'python'
			? this.getPythonFunctionRanges(document.getValue())
			: this.getBracedFunctionRanges(document.getValue());
	}

	private getPythonFunctionRanges(code: string): Range[] {
		const functionRanges: Range[] = [];
		const lines = code.split('\n');
		consoleObservableLogger.debug(`getPythonFunctionRanges(code=${code}): lines → ${lines}`);
		let functionStartLine = -1;
		consoleObservableLogger.debug(`getPythonFunctionRanges(code=${code}): functionStartLine → ${functionStartLine}`);
		let inFunction = false;
		consoleObservableLogger.debug(`getPythonFunctionRanges(code=${code}): inFunction → ${inFunction}`);
		let pythonIndentLevel = -1;
		consoleObservableLogger.debug(`>>> Entering getPythonFunctionRanges(code=${code})`);
		const pythonFunctionDeclRegex = /^(\s*)(async\s+)?(?:def\s+\w+|class\s+\w+)\s*\([^)]*\)\s*:/;

		for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
			const line = lines[lineNumber];

			// Check for Python function/class declarations
			const pythonMatch = line.match(pythonFunctionDeclRegex);
			if (pythonMatch) {
				if (inFunction) {
					// If we're already in a function and find another at the same or lower indent, close the current one
					const currentIndent = pythonMatch[1].length;
					if (currentIndent <= pythonIndentLevel) {
						functionRanges.push(new Range(functionStartLine + 1, 1, lineNumber, line.length + 1));
						inFunction = false;
					}
				}

				if (!inFunction) {
					inFunction = true;
					functionStartLine = lineNumber;
					pythonIndentLevel = pythonMatch[1].length;
				}
				continue;
			}

			// Check indentation for Python functions
			if (inFunction) {
				// Skip empty lines
				if (line.trim() === '') {
					continue;
				}

				// Get the indentation of the current line
				const currentIndent = line.match(/^\s*/)?.[0].length ?? 0;

				// If we hit a line with same or lower indentation than where the function started,
				// we've exited the function
				if (currentIndent <= pythonIndentLevel) {
					functionRanges.push(new Range(functionStartLine + 1, 1, lineNumber, line.length + 1));
					inFunction = false;
					pythonIndentLevel = -1;
				}
			}
		}

		// Handle case where Python function is at the end of the document
		if (inFunction) {
			functionRanges.push(new Range(functionStartLine + 1, 1, lines.length, lines[lines.length - 1].length + 1));
		}

		consoleObservableLogger.debug(`<<< Exiting getPythonFunctionRanges(code=${code})`);
		return functionRanges;
	}

	private getBracedFunctionRanges(code: string): Range[] {
		const functionRanges: Range[] = [];
		const lines = code.split('\n');
		consoleObservableLogger.debug(`getBracedFunctionRanges(code=${code}): lines → ${lines}`);
		let braceDepth = 0;
		let functionStartLine = -1;
		consoleObservableLogger.debug(`getBracedFunctionRanges(code=${code}): functionStartLine → ${functionStartLine}`);
		let inFunction = false;
		consoleObservableLogger.debug(`>>> Entering getBracedFunctionRanges(code=${code})`);
		const functionDeclRegex = /\b(?:function\s+\w+|(?:async\s+)?(?:\w+\s*=\s*)?\([^)]*\)\s*=>|class\s+\w+|(?:public|private|protected|static)?\s*\w+\s*\([^)]*\)\s*{)/;

		for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
			const line = lines[lineNumber];
			for (const char of line) {
				if (char === '{') {
					if (!inFunction && functionDeclRegex.test(line)) {
						inFunction = true;
						functionStartLine = lineNumber;
					}
					braceDepth++;
				} else if (char === '}') {
					braceDepth--;
					if (braceDepth === 0 && inFunction) {
						functionRanges.push(new Range(functionStartLine + 1, 1, lineNumber + 1, line.length + 1));
						inFunction = false;
					}
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting getBracedFunctionRanges(code=${code})`);
		return functionRanges;
	}

	private getCommentedRanges(document: ITextModel): Range[] {
		consoleObservableLogger.debug(`>>> Entering getCommentedRanges(document=${document})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentedRanges(document=${document})`);
		return this._getCommentedRanges(document);
	}

	private _getCommentedRanges(document: ITextModel): Range[] {
		try {
			return this.getCommentedRangesByAccurateTokenization(document);
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering _getCommentedRanges(document=${document})`);
			// Fall back to manual parsing if tokenization fails
			consoleObservableLogger.debug(`<<< Exiting _getCommentedRanges(document=${document})`);
			return this.getCommentedRangesByManualParsing(document);
		}
	}

	private getCommentedRangesByAccurateTokenization(document: ITextModel): Range[] {
		const commentRanges: Range[] = [];
		const lineCount = document.getLineCount();
		consoleObservableLogger.debug(`getCommentedRangesByAccurateTokenization(document=${document}): lineCount → ${lineCount}`);

		// Skip processing for extremely large documents
		if (lineCount > NotebookInlineVariablesController.MAX_CELL_LINES) {
			consoleObservableLogger.debug(`>>> Entering getCommentedRangesByAccurateTokenization(document=${document})`);
			consoleObservableLogger.debug(`<<< Exiting getCommentedRangesByAccurateTokenization(document=${document})`);
			return commentRanges;
		}

		// Process each line - force tokenization if needed and process tokens in a single pass
		for (let lineNumber = 1; lineNumber <= lineCount; lineNumber++) {
			// Force tokenization if needed
			if (!document.tokenization.hasAccurateTokensForLine(lineNumber)) {
				document.tokenization.forceTokenization(lineNumber);
			}

			const lineTokens = document.tokenization.getLineTokens(lineNumber);

			// Skip lines with no tokens
			if (lineTokens.getCount() === 0) {
				continue;
			}

			let startCharacter: number | undefined;

			// Check each token in the line
			for (let tokenIndex = 0; tokenIndex < lineTokens.getCount(); tokenIndex++) {
				const tokenType = lineTokens.getStandardTokenType(tokenIndex);

				if (tokenType === StandardTokenType.Comment || tokenType === StandardTokenType.String || tokenType === StandardTokenType.RegEx) {
					if (startCharacter === undefined) {
						// Start of a comment or string
						startCharacter = lineTokens.getStartOffset(tokenIndex);
					}

					const endCharacter = lineTokens.getEndOffset(tokenIndex);
					consoleObservableLogger.debug(`getCommentedRangesByAccurateTokenization(document=${document}): endCharacter → ${endCharacter}`);

					// Check if this is the end of the comment/string section (either end of line or different token type follows)
					const isLastToken = tokenIndex === lineTokens.getCount() - 1;
					const nextTokenDifferent = !isLastToken &&
						lineTokens.getStandardTokenType(tokenIndex + 1) !== tokenType;

					if (isLastToken || nextTokenDifferent) {
						// End of comment/string section
						commentRanges.push(new Range(lineNumber, startCharacter + 1, lineNumber, endCharacter + 1));
						startCharacter = undefined;
					}
				} else {
					// Reset when we hit a non-comment, non-string token
					startCharacter = undefined;
				}
			}
		}

		return commentRanges;
	}

	private getCommentedRangesByManualParsing(document: ITextModel): Range[] {
		const commentRanges: Range[] = [];
		const lines = document.getValue().split('\n');
		consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): lines → ${lines}`);
		const languageId = document.getLanguageId();
		consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): languageId → ${languageId}`);

		// Different comment patterns by language
		const lineCommentToken =
			languageId === 'python' ? '#' :
				languageId === 'javascript' || languageId === 'typescript' ? '//' :
					null;

		const blockComments =
			(languageId === 'javascript' || languageId === 'typescript') ? { start: '/*', end: '*/' } :
				null;

		let inBlockComment = false;
		consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): inBlockComment → ${inBlockComment}`);
		let blockCommentStartLine = -1;
		consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): blockCommentStartLine → ${blockCommentStartLine}`);
		let blockCommentStartCol = -1;
		consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): blockCommentStartCol → ${blockCommentStartCol}`);

		for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering getCommentedRangesByManualParsing(document=${document})`);
			const line = lines[lineNumber];
			const trimmedLine = line.trim();
			consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): trimmedLine → ${trimmedLine}`);

			// Skip empty lines
			if (trimmedLine.length === 0) {
				continue;
			}

			if (blockComments) {
				if (!inBlockComment) {
					const startIndex = line.indexOf(blockComments.start);
					consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): startIndex → ${startIndex}`);
					if (startIndex !== -1) {
						inBlockComment = true;
						blockCommentStartLine = lineNumber;
						blockCommentStartCol = startIndex;
					}
				}

				if (inBlockComment) {
					const endIndex = line.indexOf(blockComments.end);
					consoleObservableLogger.debug(`getCommentedRangesByManualParsing(document=${document}): endIndex → ${endIndex}`);
					if (endIndex !== -1) {
						commentRanges.push(new Range(
							blockCommentStartLine + 1,
							blockCommentStartCol + 1,
							lineNumber + 1,
							endIndex + blockComments.end.length + 1
						));
						inBlockComment = false;
					}
					continue;
				}
			}

			if (!inBlockComment && lineCommentToken && line.trimLeft().startsWith(lineCommentToken)) {
				const startCol = line.indexOf(lineCommentToken);
				commentRanges.push(new Range(
					lineNumber + 1,
					startCol + 1,
					lineNumber + 1,
					line.length + 1
				));
			consoleObservableLogger.debug(`<<< Exiting getCommentedRangesByManualParsing(document=${document})`);
			}
		}

		// Handle block comment at end of file
		if (inBlockComment) {
			commentRanges.push(new Range(
				blockCommentStartLine + 1,
				blockCommentStartCol + 1,
				lines.length,
				lines[lines.length - 1].length + 1
			));
		}

		return commentRanges;
	}

	private isPositionInRanges(position: Position, ranges: Range[]): boolean {
		consoleObservableLogger.debug(`>>> Entering isPositionInRanges(position=${position},ranges=${ranges})`);
		consoleObservableLogger.debug(`<<< Exiting isPositionInRanges(position=${position},ranges=${ranges})`);
		return ranges.some(range => range.containsPosition(position));
	}

	private updateCellInlineDecorations(cell: ICellViewModel, decorations: IModelDeltaDecoration[]) {
		consoleObservableLogger.debug(`>>> Entering updateCellInlineDecorations(cell=${cell},decorations=${decorations})`);
		const oldDecorations = this.cellDecorationIds.get(cell) ?? [];
		this.cellDecorationIds.set(cell, cell.deltaModelDecorations(
			oldDecorations,
			decorations
		));
		consoleObservableLogger.debug(`<<< Exiting updateCellInlineDecorations(cell=${cell},decorations=${decorations})`);
	}

	private initCellContentListener(cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering initCellContentListener(cell=${cell})`);
		const cellModel = cell.textModel;
		if (!cellModel) {
			return; // should not happen
		}

		// Clear decorations on content change
		this.cellContentListeners.set(cell.uri, cellModel.onDidChangeContent(() => {
			this.clearCellInlineDecorations(cell);
		}));
		consoleObservableLogger.debug(`<<< Exiting initCellContentListener(cell=${cell})`);
	}

	private clearCellInlineDecorations(cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering clearCellInlineDecorations(cell=${cell})`);
		const cellDecorations = this.cellDecorationIds.get(cell) ?? [];
		if (cellDecorations) {
			consoleObservableLogger.debug(`clearCellInlineDecorations(cell=${cell}): cellDecorations → ${cellDecorations}`);
			cell.deltaModelDecorations(cellDecorations, []);
			this.cellDecorationIds.delete(cell);
		}

		const listener = this.cellContentListeners.get(cell.uri);
		consoleObservableLogger.debug(`clearCellInlineDecorations(cell=${cell}): listener → ${listener}`);
		if (listener) {
			listener.dispose();
			this.cellContentListeners.delete(cell.uri);
			consoleObservableLogger.debug(`<<< Exiting clearCellInlineDecorations(cell=${cell})`);
		}
	}

	private _clearNotebookInlineDecorations() {
		consoleObservableLogger.debug('>>> Entering _clearNotebookInlineDecorations()');
		this.cellDecorationIds.forEach((_, cell) => {
			this.clearCellInlineDecorations(cell);
		});
		consoleObservableLogger.debug('<<< Exiting _clearNotebookInlineDecorations()');
	}

	public clearNotebookInlineDecorations() {
		consoleObservableLogger.debug('>>> Entering clearNotebookInlineDecorations()');
		this._clearNotebookInlineDecorations();
		consoleObservableLogger.debug('<<< Exiting clearNotebookInlineDecorations()');
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._clearNotebookInlineDecorations();
		this.currentCancellationTokenSources.forEach(source => source.cancel());
		this.currentCancellationTokenSources.clear();
		this.cellContentListeners.forEach(listener => listener.dispose());
		this.cellContentListeners.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

registerNotebookContribution(NotebookInlineVariablesController.id, NotebookInlineVariablesController);

registerAction2(class ClearNotebookInlineValues extends NotebookAction {
	constructor() {
		super({
			id: 'notebook.clearAllInlineValues',
			title: localize('clearAllInlineValues', 'Clear All Inline Values'),
		});
	}

	override runWithContext(accessor: ServicesAccessor, context: INotebookActionContext): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering runWithContext(accessor=${accessor},context=${context})`);
		const editor = context.notebookEditor;
		const controller = editor.getContribution<NotebookInlineVariablesController>(NotebookInlineVariablesController.id);
		consoleObservableLogger.debug(`runWithContext(accessor=${accessor},context=${context}): controller → ${controller}`);
		controller.clearNotebookInlineDecorations();
		consoleObservableLogger.debug(`<<< Exiting runWithContext(accessor=${accessor},context=${context})`);
		return Promise.resolve();
	}

});
