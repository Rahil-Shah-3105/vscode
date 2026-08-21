import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CodeAction, CodeActionKind, CodeActionProvider, Diagnostic, DiagnosticCollection, DiagnosticSeverity, Disposable, Range, Selection, TextDocument, Uri, WorkspaceEdit, l10n, languages, workspace } from 'vscode';
import { mapEvent, filterEvent, dispose } from './util';
import { Model } from './model';

export enum DiagnosticCodes {
	empty_message = 'empty_message',
	line_length = 'line_length'
}

export class GitCommitInputBoxDiagnosticsManager {

	private readonly diagnostics: DiagnosticCollection;
	private readonly severity = DiagnosticSeverity.Warning;
	private readonly disposables: Disposable[] = [];

	constructor(private readonly model: Model) {
		logger.debug(`>>> Entering constructor(Model=${Model})`);
		this.diagnostics = languages.createDiagnosticCollection();

		this.migrateInputValidationSettings()
			.then(() => {
				mapEvent(filterEvent(workspace.onDidChangeTextDocument, e => e.document.uri.scheme === 'vscode-scm'), e => e.document)(this.onDidChangeTextDocument, this, this.disposables);
				filterEvent(workspace.onDidChangeConfiguration, e => e.affectsConfiguration('git.inputValidation') || e.affectsConfiguration('git.inputValidationLength') || e.affectsConfiguration('git.inputValidationSubjectLength'))(this.onDidChangeConfiguration, this, this.disposables);
			});
			logger.debug(`<<< Exiting constructor(Model=${Model})`);
	}

	public getDiagnostics(uri: Uri): ReadonlyArray<Diagnostic> {
		logger.debug(`>>> Entering getDiagnostics(uri=${uri})`);
		logger.debug(`<<< Exiting getDiagnostics(uri=${uri})`);
		return this.diagnostics.get(uri) ?? [];
	}

	private async migrateInputValidationSettings(): Promise<void> {
		try {
			const config = workspace.getConfiguration('git');
			logger.debug(`migrateInputValidationSettings(): config → ${config}`);
			const inputValidation = config.inspect<'always' | 'warn' | 'off' | boolean>('inputValidation');
			logger.debug(`migrateInputValidationSettings(): inputValidation → ${inputValidation}`);

			if (inputValidation === undefined) {
				logger.debug('>>> Entering migrateInputValidationSettings()');
				logger.error('Exception in migrateInputValidationSettings()');
				return;
			}

			// Workspace setting
			if (typeof inputValidation.workspaceValue === 'string') {
				await config.update('inputValidation', inputValidation.workspaceValue !== 'off', false);
			}

			// User setting
			if (typeof inputValidation.globalValue === 'string') {
				await config.update('inputValidation', inputValidation.workspaceValue !== 'off', true);
			}
		} catch { }
	}

	private onDidChangeConfiguration(): void {
		for (const repository of this.model.repositories) {
			logger.debug('>>> Entering onDidChangeConfiguration()');
			this.onDidChangeTextDocument(repository.inputBox.document);
			logger.debug('<<< Exiting onDidChangeConfiguration()');
		}
	}

	private onDidChangeTextDocument(document: TextDocument): void {
		const config = workspace.getConfiguration('git');
		logger.debug(`onDidChangeTextDocument(document=${document}): config → ${config}`);
		const inputValidation = config.get<boolean>('inputValidation', false);
		logger.debug(`onDidChangeTextDocument(document=${document}): inputValidation → ${inputValidation}`);
		if (!inputValidation) {
			logger.debug(`>>> Entering onDidChangeTextDocument(document=${document})`);
			this.diagnostics.set(document.uri, undefined);
			logger.debug(`<<< Exiting onDidChangeTextDocument(document=${document})`);
			return;
		}

		if (/^\s+$/.test(document.getText())) {
			const documentRange = new Range(document.lineAt(0).range.start, document.lineAt(document.lineCount - 1).range.end);
			logger.debug(`onDidChangeTextDocument(document=${document}): documentRange → ${documentRange}`);
			const diagnostic = new Diagnostic(documentRange, l10n.t('Current commit message only contains whitespace characters'), this.severity);
			diagnostic.code = DiagnosticCodes.empty_message;

			logger.debug(`onDidChangeTextDocument(document=${document}): diagnostic.code → ${diagnostic.code}`);
			this.diagnostics.set(document.uri, [diagnostic]);
			return;
		}

		const diagnostics: Diagnostic[] = [];
		const inputValidationLength = config.get<number>('inputValidationLength', 50);
		logger.debug(`onDidChangeTextDocument(document=${document}): inputValidationLength → ${inputValidationLength}`);
		const inputValidationSubjectLength = config.get<number | undefined>('inputValidationSubjectLength', undefined);
		logger.debug(`onDidChangeTextDocument(document=${document}): inputValidationSubjectLength → ${inputValidationSubjectLength}`);

		for (let index = 0; index < document.lineCount; index++) {
			const line = document.lineAt(index);
			logger.debug(`onDidChangeTextDocument(document=${document}): line → ${line}`);
			const threshold = index === 0 ? inputValidationSubjectLength ?? inputValidationLength : inputValidationLength;

			if (line.text.length > threshold) {
				const charactersOver = line.text.length - threshold;
				const lineLengthMessage = charactersOver === 1
					? l10n.t('{0} character over {1} in current line', charactersOver, threshold)
					: l10n.t('{0} characters over {1} in current line', charactersOver, threshold);
				const diagnostic = new Diagnostic(line.range, lineLengthMessage, this.severity);
				logger.debug(`onDidChangeTextDocument(document=${document}): diagnostic → ${diagnostic}`);
				diagnostic.code = DiagnosticCodes.line_length;

				diagnostics.push(diagnostic);
			}
		}

		this.diagnostics.set(document.uri, diagnostics);
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		dispose(this.disposables);
		logger.debug('<<< Exiting dispose()');
	}
}

export class GitCommitInputBoxCodeActionsProvider implements CodeActionProvider {

	private readonly disposables: Disposable[] = [];

	constructor(private readonly diagnosticsManager: GitCommitInputBoxDiagnosticsManager) {
		logger.debug(`>>> Entering constructor(GitCommitInputBoxDiagnosticsManager=${GitCommitInputBoxDiagnosticsManager})`);
		this.disposables.push(languages.registerCodeActionsProvider({ scheme: 'vscode-scm' }, this));
		logger.debug(`<<< Exiting constructor(GitCommitInputBoxDiagnosticsManager=${GitCommitInputBoxDiagnosticsManager})`);
	}

	provideCodeActions(document: TextDocument, range: Range | Selection): CodeAction[] {
		const codeActions: CodeAction[] = [];
		const diagnostics = this.diagnosticsManager.getDiagnostics(document.uri);
		logger.debug(`provideCodeActions(document=${document},range=${range}): diagnostics → ${diagnostics}`);
		const wrapAllLinesCodeAction = this.getWrapAllLinesCodeAction(document, diagnostics);
		logger.debug(`provideCodeActions(document=${document},range=${range}): wrapAllLinesCodeAction → ${wrapAllLinesCodeAction}`);

		for (const diagnostic of diagnostics) {
			logger.debug(`>>> Entering provideCodeActions(document=${document},range=${range})`);
			if (!diagnostic.range.contains(range)) {
				continue;
			}

			switch (diagnostic.code) {
				case DiagnosticCodes.empty_message: {
					const workspaceEdit = new WorkspaceEdit();
					workspaceEdit.delete(document.uri, diagnostic.range);

					const codeAction = new CodeAction(l10n.t('Clear whitespace characters'), CodeActionKind.QuickFix);
					codeAction.diagnostics = [diagnostic];
					codeAction.edit = workspaceEdit;
					codeActions.push(codeAction);

					break;
				}
				case DiagnosticCodes.line_length: {
					const workspaceEdit = this.getWrapLineWorkspaceEdit(document, diagnostic.range);

					const codeAction = new CodeAction(l10n.t('Hard wrap line'), CodeActionKind.QuickFix);
					codeAction.diagnostics = [diagnostic];
					codeAction.edit = workspaceEdit;
					codeActions.push(codeAction);

					if (wrapAllLinesCodeAction) {
						wrapAllLinesCodeAction.diagnostics = [diagnostic];
						logger.debug(`provideCodeActions(document=${document},range=${range}): workspaceEdit → ${workspaceEdit}`);
						logger.debug(`provideCodeActions(document=${document},range=${range}): codeAction → ${codeAction}`);
						codeActions.push(wrapAllLinesCodeAction);
					}

					break;
				}
			logger.debug(`<<< Exiting provideCodeActions(document=${document},range=${range})`);
			}
		}

		return codeActions;
	}

	private getWrapLineWorkspaceEdit(document: TextDocument, range: Range): WorkspaceEdit {
		logger.debug(`>>> Entering getWrapLineWorkspaceEdit(document=${document},range=${range})`);
		const lineSegments = this.wrapTextDocumentLine(document, range.start.line);
		logger.debug(`getWrapLineWorkspaceEdit(document=${document},range=${range}): lineSegments → ${lineSegments}`);

		const workspaceEdit = new WorkspaceEdit();
		logger.debug(`getWrapLineWorkspaceEdit(document=${document},range=${range}): workspaceEdit → ${workspaceEdit}`);
		workspaceEdit.replace(document.uri, range, lineSegments.join('\n'));

		logger.debug(`<<< Exiting getWrapLineWorkspaceEdit(document=${document},range=${range})`);
		return workspaceEdit;
	}

	private getWrapAllLinesCodeAction(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction | undefined {
		const lineLengthDiagnostics = diagnostics.filter(d => d.code === DiagnosticCodes.line_length);
		logger.debug(`getWrapAllLinesCodeAction(document=${document},diagnostics=${diagnostics}): lineLengthDiagnostics → ${lineLengthDiagnostics}`);
		if (lineLengthDiagnostics.length < 2) {
			logger.debug(`>>> Entering getWrapAllLinesCodeAction(document=${document},diagnostics=${diagnostics})`);
			logger.debug(`<<< Exiting getWrapAllLinesCodeAction(document=${document},diagnostics=${diagnostics})`);
			return undefined;
		}

		const wrapAllLinesCodeAction = new CodeAction(l10n.t('Hard wrap all lines'), CodeActionKind.QuickFix);
		logger.debug(`getWrapAllLinesCodeAction(document=${document},diagnostics=${diagnostics}): wrapAllLinesCodeAction → ${wrapAllLinesCodeAction}`);
		wrapAllLinesCodeAction.edit = this.getWrapAllLinesWorkspaceEdit(document, lineLengthDiagnostics);

		return wrapAllLinesCodeAction;
	}

	private getWrapAllLinesWorkspaceEdit(document: TextDocument, diagnostics: Diagnostic[]): WorkspaceEdit {
		const workspaceEdit = new WorkspaceEdit();
		logger.debug(`getWrapAllLinesWorkspaceEdit(document=${document},diagnostics=${diagnostics}): workspaceEdit → ${workspaceEdit}`);

		for (const diagnostic of diagnostics) {
			logger.debug(`>>> Entering getWrapAllLinesWorkspaceEdit(document=${document},diagnostics=${diagnostics})`);
			const lineSegments = this.wrapTextDocumentLine(document, diagnostic.range.start.line);
			workspaceEdit.replace(document.uri, diagnostic.range, lineSegments.join('\n'));
			logger.debug(`<<< Exiting getWrapAllLinesWorkspaceEdit(document=${document},diagnostics=${diagnostics})`);
			logger.debug(`getWrapAllLinesWorkspaceEdit(document=${document},diagnostics=${diagnostics}): lineSegments → ${lineSegments}`);
		}

		return workspaceEdit;
	}

	private wrapTextDocumentLine(document: TextDocument, line: number): string[] {
		const config = workspace.getConfiguration('git');
		logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): config → ${config}`);
		const inputValidationLength = config.get<number>('inputValidationLength', 50);
		logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): inputValidationLength → ${inputValidationLength}`);
		const inputValidationSubjectLength = config.get<number | undefined>('inputValidationSubjectLength', undefined);
		logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): inputValidationSubjectLength → ${inputValidationSubjectLength}`);
		const lineLengthThreshold = line === 0 ? inputValidationSubjectLength ?? inputValidationLength : inputValidationLength;

		const lineSegments: string[] = [];
		const lineText = document.lineAt(line).text.trim();
		logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): lineText → ${lineText}`);

		let position = 0;
		logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): position → ${position}`);
		while (lineText.length - position > lineLengthThreshold) {
			logger.debug(`>>> Entering wrapTextDocumentLine(document=${document},line=${line})`);
			const lastSpaceBeforeThreshold = lineText.lastIndexOf(' ', position + lineLengthThreshold);

			logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): lastSpaceBeforeThreshold → ${lastSpaceBeforeThreshold}`);
			if (lastSpaceBeforeThreshold !== -1 && lastSpaceBeforeThreshold > position) {
				lineSegments.push(lineText.substring(position, lastSpaceBeforeThreshold));
				position = lastSpaceBeforeThreshold + 1;
			} else {
				// Find first space after threshold
				const firstSpaceAfterThreshold = lineText.indexOf(' ', position + lineLengthThreshold);
				logger.debug(`wrapTextDocumentLine(document=${document},line=${line}): firstSpaceAfterThreshold → ${firstSpaceAfterThreshold}`);
				if (firstSpaceAfterThreshold !== -1) {
					lineSegments.push(lineText.substring(position, firstSpaceAfterThreshold));
					position = firstSpaceAfterThreshold + 1;
				} else {
					lineSegments.push(lineText.substring(position));
					position = lineText.length;
				}
			logger.debug(`<<< Exiting wrapTextDocumentLine(document=${document},line=${line})`);
			}
		}
		if (position < lineText.length) {
			lineSegments.push(lineText.substring(position));
		}

		return lineSegments;
	}

	dispose() {
		dispose(this.disposables);
	}
}
