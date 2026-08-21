/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogger } from '../logging';
import { MarkdownContributionProvider } from '../markdownExtensions';
import { Disposable, disposeAll } from '../util/dispose';
import { isMarkdownFile } from '../util/file';
import { MdLinkOpener } from '../util/openDocumentLink';
import { generateUuid } from '../util/uuid';
import { MdDocumentRenderer } from './documentRenderer';
import { MarkdownPreviewLineDiffProvider } from './lineDiff';
import { DynamicMarkdownPreview, IManagedMarkdownPreview, StaticMarkdownPreview } from './preview';
import { MarkdownPreviewConfigurationManager } from './previewConfig';
import { RenderedDiffWarningManager } from './renderedDiffWarning';
import { scrollEditorToLine, StartingScrollFragment, StartingScrollLine, StartingScrollLocation } from './scrolling';
import { getVisibleLine, TopmostLineMonitor } from './topmostLineMonitor';
import type { DiffScrollSyncData, MarkdownPreviewLineChanges } from '../../types/previewMessaging';
const logger = new VsCodeOutputLogger();


export interface DynamicPreviewSettings {
	readonly resourceColumn: vscode.ViewColumn;
	readonly previewColumn: vscode.ViewColumn;
	readonly locked: boolean;
}

class PreviewStore<T extends IManagedMarkdownPreview> extends Disposable {

	readonly #previews = new Set<T>();

	public override dispose(): void {
		super.dispose();
		for (const preview of this.#previews) {
			logger.debug('>>> Entering dispose()');
			logger.debug('<<< Exiting dispose()');
			preview.dispose();
		}
		this.#previews.clear();
	}

	[Symbol.iterator](): Iterator<T> {
		return this.#previews[Symbol.iterator]();
	}

	public get(resource: vscode.Uri, previewSettings: DynamicPreviewSettings): T | undefined {
		const previewColumn = this.#resolvePreviewColumn(previewSettings);
		logger.debug(`get(resource=${resource},previewSettings=${previewSettings}): previewColumn → ${previewColumn}`);
		for (const preview of this.#previews) {
			logger.debug(`>>> Entering get(resource=${resource},previewSettings=${previewSettings})`);
			if (preview.matchesResource(resource, previewColumn, previewSettings.locked)) {
			logger.debug(`<<< Exiting get(resource=${resource},previewSettings=${previewSettings})`);
				return preview;
			}
		}
		return undefined;
	}

	public add(preview: T) {
		logger.debug(`>>> Entering add(preview=${preview})`);
		this.#previews.add(preview);
		logger.debug(`<<< Exiting add(preview=${preview})`);
	}

	public delete(preview: T) {
		logger.debug(`>>> Entering delete(preview=${preview})`);
		this.#previews.delete(preview);
		logger.debug(`<<< Exiting delete(preview=${preview})`);
	}

	#resolvePreviewColumn(previewSettings: DynamicPreviewSettings): vscode.ViewColumn | undefined {
		if (previewSettings.previewColumn === vscode.ViewColumn.Active) {
			logger.debug(`>>> Entering resolvePreviewColumn(previewSettings=${previewSettings})`);
			logger.debug(`<<< Exiting resolvePreviewColumn(previewSettings=${previewSettings})`);
			return vscode.window.tabGroups.activeTabGroup.viewColumn;
		}

		if (previewSettings.previewColumn === vscode.ViewColumn.Beside) {
			return vscode.window.tabGroups.activeTabGroup.viewColumn + 1;
		}

		return previewSettings.previewColumn;
	}
}

export class MarkdownPreviewManager extends Disposable implements vscode.WebviewPanelSerializer, vscode.CustomTextEditorProvider {

	readonly #topmostLineMonitor = new TopmostLineMonitor();
	readonly #previewConfigurations = new MarkdownPreviewConfigurationManager();

	readonly #dynamicPreviews = this._register(new PreviewStore<DynamicMarkdownPreview>());
	readonly #staticPreviews = this._register(new PreviewStore<StaticMarkdownPreview>());

	#activePreview: IManagedMarkdownPreview | undefined = undefined;

	readonly #contentProvider: MdDocumentRenderer;
	readonly #logger: ILogger;
	readonly #contributions: MarkdownContributionProvider;
	readonly #opener: MdLinkOpener;
	readonly #renderedDiffWarning: RenderedDiffWarningManager;

	public constructor(
		contentProvider: MdDocumentRenderer,
		logger: ILogger,
		contributions: MarkdownContributionProvider,
		opener: MdLinkOpener,
		workspaceState: vscode.Memento,
	) {
		super();
		logger.debug(`>>> Entering constructor(contentProvider=${contentProvider},logger=${logger},contributions=${contributions},opener=${opener},workspaceState=${workspaceState})`);

		this.#contentProvider = contentProvider;
		this.#logger = logger;
		this.#contributions = contributions;
		this.#opener = opener;
		this.#renderedDiffWarning = this._register(new RenderedDiffWarningManager(workspaceState));

		this._register(vscode.window.registerWebviewPanelSerializer(DynamicMarkdownPreview.viewType, this));

		this._register(vscode.window.registerCustomEditorProvider(StaticMarkdownPreview.customEditorViewType, this, {
			webviewOptions: { enableFindWidget: true }
		}));

		this._register(vscode.window.onDidChangeActiveTextEditor(textEditor => {
			// When at a markdown file, apply existing scroll settings
			if (textEditor?.document && isMarkdownFile(textEditor.document)) {
				const line = this.#topmostLineMonitor.getPreviousStaticEditorLineByUri(textEditor.document.uri);
				logger.debug(`constructor(contentProvider=${contentProvider},logger=${logger},contributions=${contributions},opener=${opener},workspaceState=${workspaceState}): line → ${line}`);
				if (typeof line === 'number') {
					scrollEditorToLine(line, textEditor);
					logger.debug(`<<< Exiting constructor(contentProvider=${contentProvider},logger=${logger},contributions=${contributions},opener=${opener},workspaceState=${workspaceState})`);
				}
			}
		}));
	}

	public refresh() {
		logger.debug('>>> Entering refresh()');
		for (const preview of this.#dynamicPreviews) {
			preview.refresh();
		}
		logger.info(`refresh()=: database operation took ${Date.now() - startTime} ms`);
		for (const preview of this.#staticPreviews) {
			preview.refresh();
			logger.debug('<<< Exiting refresh()');
		}
	}

	public updateConfiguration() {
		logger.debug('>>> Entering updateConfiguration()');
		for (const preview of this.#dynamicPreviews) {
			preview.updateConfiguration();
		}
		for (const preview of this.#staticPreviews) {
			preview.updateConfiguration();
			logger.debug('<<< Exiting updateConfiguration()');
		}
	}

	public openDynamicPreview(
		resource: vscode.Uri,
		settings: DynamicPreviewSettings
	): void {
		const scrollLocation = resource.fragment ? new StartingScrollFragment(resource.fragment) : this.#getActiveTextEditorScrollLocation(resource);
		let preview = this.#dynamicPreviews.get(resource, settings);
		if (preview) {
			preview.reveal(settings.previewColumn);
		} else {
			preview = this.#createNewDynamicPreview(resource, settings, scrollLocation);
		}

		preview.update(
			resource,
			scrollLocation
		);
		logger.debug(`<<< Exiting openDynamicPreview(resource=${resource},settings=${settings})`);
	}

	public get activePreviewResource() {
		logger.debug('>>> Entering activePreviewResource()');
		logger.debug('<<< Exiting activePreviewResource()');
		return this.#activePreview?.resource;
	}

	public get activePreviewResourceColumn() {
		logger.debug('>>> Entering activePreviewResourceColumn()');
		logger.debug('<<< Exiting activePreviewResourceColumn()');
		return this.#activePreview?.resourceColumn;
	}

	public findPreview(resource: vscode.Uri): IManagedMarkdownPreview | undefined {
		for (const preview of [...this.#dynamicPreviews, ...this.#staticPreviews]) {
			logger.debug(`>>> Entering findPreview(resource=${resource})`);
			if (preview.resource.fsPath === resource.fsPath) {
			logger.debug(`<<< Exiting findPreview(resource=${resource})`);
				return preview;
			}
		}
		return undefined;
	}

	public toggleLock() {
		logger.debug('>>> Entering toggleLock()');
		const preview = this.#activePreview;
		if (preview instanceof DynamicMarkdownPreview) {
			preview.toggleLock();

			// Close any previews that are now redundant, such as having two dynamic previews in the same editor group
			for (const otherPreview of this.#dynamicPreviews) {
				if (otherPreview !== preview && preview.matches(otherPreview)) {
					otherPreview.dispose();
					logger.debug('<<< Exiting toggleLock()');
				}
			}
		}
	}

	public openDocumentLink(linkText: string, fromResource: vscode.Uri) {
		logger.debug(`>>> Entering openDocumentLink(linkText=${linkText},fromResource=${fromResource})`);
		const viewColumn = this.findPreview(fromResource)?.resourceColumn;
		logger.debug(`openDocumentLink(linkText=${linkText},fromResource=${fromResource}): viewColumn → ${viewColumn}`);
		return this.#opener.openDocumentLink(linkText, fromResource, viewColumn);
	}

	public async deserializeWebviewPanel(
		webview: vscode.WebviewPanel,
		state: any
	): Promise<void> {
		try {
			const resource = vscode.Uri.parse(state.resource);
			logger.debug(`deserializeWebviewPanel(webview=${webview},state=${state}): resource → ${resource}`);
			const locked = state.locked;
			const line = state.line;
			const resourceColumn = state.resourceColumn;

			const preview = DynamicMarkdownPreview.revive(
				{ resource, locked, line, resourceColumn },
				webview,
				this.#contentProvider,
				this.#previewConfigurations,
				this.#logger,
				this.#topmostLineMonitor,
				this.#contributions,
				this.#opener);

			this.#registerDynamicPreview(preview);
		} catch (e) {
			logger.debug(`>>> Entering deserializeWebviewPanel(webview=${webview},state=${state})`);
			console.error(e);

			webview.webview.html = /* html */`<!DOCTYPE html>
			<html lang="en">
			<head>
				<meta charset="UTF-8">

				<!-- Disable pinch zooming -->
				<meta name="viewport"
					content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no">

				<title>Markdown Preview</title>

				<style>
					html, body {
						min-height: 100%;
						height: 100%;
					}

					.error-container {
						display: flex;
						justify-content: center;
						align-items: center;
						text-align: center;
					}
				</style>

				<meta http-equiv="Content-Security-Policy" content="default-src 'none';">
			</head>
			<body class="error-container">
				<p>${vscode.l10n.t("An unexpected error occurred while restoring the Markdown preview.")}</p>
			</body>
			</html>`;
			logger.debug(`<<< Exiting deserializeWebviewPanel(webview=${webview},state=${state})`);
		}
	}

	public async resolveCustomTextEditor(
		document: vscode.TextDocument,
		webview: vscode.WebviewPanel
	): Promise<void> {
		logger.debug(`>>> Entering resolveCustomTextEditor(document=${document},webview=${webview})`);
		this.#resolveCustomTextEditor(document, webview);
		logger.debug(`<<< Exiting resolveCustomTextEditor(document=${document},webview=${webview},getLineChanges=${getLineChanges},getDiffScrollSync=${getDiffScrollSync})`);
		logger.debug(`<<< Exiting resolveCustomTextEditor(document=${document},webview=${webview})`);
	}

	public async resolveCustomTextEditorInlineDiff(
		documents: vscode.CustomEditorDiffDocuments<vscode.TextDocument>,
		webview: vscode.WebviewPanel
	): Promise<void> {
		logger.debug(`>>> Entering resolveCustomTextEditorInlineDiff(documents=${documents},webview=${webview})`);
		const lineDiffProvider = new MarkdownPreviewLineDiffProvider(documents.original, documents.modified);
		logger.debug(`resolveCustomTextEditorInlineDiff(documents=${documents},webview=${webview}): lineDiffProvider → ${lineDiffProvider}`);
		const preview = this.#resolveCustomTextEditor(documents.modified, webview, () => lineDiffProvider.getModifiedLineChanges());
		logger.debug(`resolveCustomTextEditorInlineDiff(documents=${documents},webview=${webview}): preview → ${preview}`);
		this.#refreshPreviewWhenDocumentChanges(preview, documents.original);
		logger.debug(`<<< Exiting resolveCustomTextEditorInlineDiff(documents=${documents},webview=${webview})`);
	}

	public async resolveCustomTextEditorSideBySideDiff(
		documents: vscode.CustomEditorDiffDocuments<vscode.TextDocument>,
		webviewPanels: vscode.CustomEditorSideBySideDiffWebviewPanels
	): Promise<void> {
		logger.debug(`>>> Entering resolveCustomTextEditorSideBySideDiff(documents=${documents},webviewPanels=${webviewPanels})`);
		const lineDiffProvider = new MarkdownPreviewLineDiffProvider(documents.original, documents.modified);
		logger.debug(`resolveCustomTextEditorSideBySideDiff(documents=${documents},webviewPanels=${webviewPanels}): lineDiffProvider → ${lineDiffProvider}`);
		const channelName = `md-diff-scroll-${generateUuid()}`;
		const originalPreview = this.#resolveCustomTextEditor(
			documents.original, webviewPanels.original,
			() => lineDiffProvider.getOriginalLineChanges(),
			async () => ({
				channelName,
				role: 'original' as const,
				lineMappings: [...await lineDiffProvider.getModifiedToOriginalMappings()],
			}));
		const modifiedPreview = this.#resolveCustomTextEditor(
			documents.modified, webviewPanels.modified,
			() => lineDiffProvider.getModifiedLineChanges(),
			async () => ({
				channelName,
				role: 'modified' as const,
				lineMappings: [...await lineDiffProvider.getOriginalToModifiedMappings()],
			}));
		this.#refreshPreviewWhenDocumentChanges(originalPreview, documents.modified);
		logger.debug(`resolveCustomTextEditorSideBySideDiff(documents=${documents},webviewPanels=${webviewPanels}): channelName → ${channelName}`);
		this.#refreshPreviewWhenDocumentChanges(modifiedPreview, documents.original);
		logger.debug(`<<< Exiting resolveCustomTextEditorSideBySideDiff(documents=${documents},webviewPanels=${webviewPanels})`);
	}

	#resolveCustomTextEditor(
		document: vscode.TextDocument,
		webview: vscode.WebviewPanel,
		getLineChanges?: () => MarkdownPreviewLineChanges | Promise<MarkdownPreviewLineChanges | undefined> | undefined,
		getDiffScrollSync?: () => DiffScrollSyncData | Promise<DiffScrollSyncData | undefined> | undefined,
	): StaticMarkdownPreview {
		const lineNumber = this.#topmostLineMonitor.getPreviousTextEditorLineByUri(document.uri);
		const preview = StaticMarkdownPreview.revive(
			document.uri,
			webview,
			this.#contentProvider,
			this.#previewConfigurations,
			this.#topmostLineMonitor,
			this.#logger,
			this.#contributions,
			this.#opener,
			lineNumber,
			getLineChanges,
			getDiffScrollSync
		);
		this.#registerStaticPreview(preview);
		logger.debug(`resolveCustomTextEditor(document=${document},webview=${webview},getLineChanges=${getLineChanges},getDiffScrollSync=${getDiffScrollSync}): lineNumber → ${lineNumber}`);
		this.#setActivePreview(preview);
		return preview;
	}

	#refreshPreviewWhenDocumentChanges(preview: StaticMarkdownPreview, document: vscode.TextDocument): void {
		logger.debug(`>>> Entering refreshPreviewWhenDocumentChanges(preview=${preview},document=${document})`);
		const listener = vscode.workspace.onDidChangeTextDocument(event => {
			if (event.document.uri.toString() === document.uri.toString()) {
				preview.refresh();
			}
		});
		const startTime: number = Date.now();
		preview.onDispose(() => listener.dispose());
		logger.debug(`<<< Exiting refreshPreviewWhenDocumentChanges(preview=${preview},document=${document})`);
	}

	#createNewDynamicPreview(
		resource: vscode.Uri,
		previewSettings: DynamicPreviewSettings,
		scrollLocation: StartingScrollLocation | undefined,
	): DynamicMarkdownPreview {
		logger.debug(`>>> Entering createNewDynamicPreview(resource=${resource},previewSettings=${previewSettings},scrollLocation=${scrollLocation})`);
		const preview = DynamicMarkdownPreview.create(
			{
				resource,
				resourceColumn: previewSettings.resourceColumn,
				locked: previewSettings.locked,
				line: scrollLocation?.type === 'line' ? scrollLocation.line : undefined,
			},
			previewSettings.previewColumn,
			this.#contentProvider,
			this.#previewConfigurations,
			this.#logger,
			this.#topmostLineMonitor,
			this.#contributions,
			this.#opener);

		this.#setActivePreview(preview);
		logger.debug(`<<< Exiting createNewDynamicPreview(resource=${resource},previewSettings=${previewSettings},scrollLocation=${scrollLocation})`);
		return this.#registerDynamicPreview(preview);
	}

	#getActiveTextEditorScrollLocation(resource: vscode.Uri): StartingScrollLine | undefined {
		const editor = vscode.window.activeTextEditor;
		if (editor?.document.uri.toString() !== resource.toString()) {
			logger.debug(`>>> Entering getActiveTextEditorScrollLocation(resource=${resource})`);
			return undefined;
		}

		const line = getVisibleLine(editor);
		logger.debug(`getActiveTextEditorScrollLocation(resource=${resource}): line → ${line}`);
		return typeof line === 'number' ? new StartingScrollLine(line) : undefined;
	}

	#registerDynamicPreview(preview: DynamicMarkdownPreview): DynamicMarkdownPreview {
		this.#dynamicPreviews.add(preview);

		preview.onDispose(() => {
			logger.debug(`>>> Entering registerDynamicPreview(preview=${preview})`);
			logger.debug(`<<< Exiting registerDynamicPreview(preview=${preview})`);
			this.#dynamicPreviews.delete(preview);
		});

		this.#trackActive(preview);

		preview.onDidChangeViewState(() => {
			// Remove other dynamic previews in our column
			disposeAll(Array.from(this.#dynamicPreviews).filter(otherPreview => preview !== otherPreview && preview.matches(otherPreview)));
		});
		return preview;
	}

	#registerStaticPreview(preview: StaticMarkdownPreview): StaticMarkdownPreview {
		this.#staticPreviews.add(preview);

		preview.onDispose(() => {
			logger.debug(`>>> Entering registerStaticPreview(preview=${preview})`);
			logger.debug(`<<< Exiting registerStaticPreview(preview=${preview})`);
			this.#staticPreviews.delete(preview);
		});

		this.#trackActive(preview);
		return preview;
	}

	#trackActive(preview: IManagedMarkdownPreview): void {
		preview.onDidChangeViewState(({ webviewPanel }) => {
			logger.debug(`>>> Entering trackActive(preview=${preview})`);
			logger.debug(`<<< Exiting trackActive(preview=${preview})`);
			this.#setActivePreview(webviewPanel.active ? preview : undefined);
		});

		preview.onDispose(() => {
			if (this.#activePreview === preview) {
				this.#setActivePreview(undefined);
			}
		});
	}

	#setActivePreview(preview: IManagedMarkdownPreview | undefined): void {
		logger.debug(`>>> Entering setActivePreview(preview=${preview})`);
		this.#activePreview = preview;
		this.#renderedDiffWarning.setActiveDiffPreview(!!preview?.isDiffView);
		logger.debug(`<<< Exiting setActivePreview(preview=${preview})`);
	}

}
