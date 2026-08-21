consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrandedService } from '../../../../platform/instantiation/common/instantiation.js';
import { INotebookEditor, INotebookEditorContribution, INotebookEditorContributionCtor, INotebookEditorContributionDescription } from './notebookBrowser.js';


class EditorContributionRegistry {
	public static readonly INSTANCE = new EditorContributionRegistry();
	private readonly editorContributions: INotebookEditorContributionDescription[];

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`constructor(): this.editorContributions → ${this.editorContributions}`);
		this.editorContributions = [];
	}

	public registerEditorContribution<Services extends BrandedService[]>(id: string, ctor: { new(editor: INotebookEditor, ...services: Services): INotebookEditorContribution }): void {
		consoleObservableLogger.debug(`>>> Entering registerEditorContribution(id=${id},ctor=${ctor})`);
		this.editorContributions.push({ id, ctor: ctor as INotebookEditorContributionCtor });
		consoleObservableLogger.debug(`<<< Exiting registerEditorContribution(id=${id},ctor=${ctor})`);
	}

	public getEditorContributions(): INotebookEditorContributionDescription[] {
		consoleObservableLogger.debug('>>> Entering getEditorContributions()');
		consoleObservableLogger.debug('<<< Exiting getEditorContributions()');
		return this.editorContributions.slice(0);
	}
}

export function registerNotebookContribution<Services extends BrandedService[]>(id: string, ctor: { new(editor: INotebookEditor, ...services: Services): INotebookEditorContribution }): void {
	EditorContributionRegistry.INSTANCE.registerEditorContribution(id, ctor);
}

export namespace NotebookEditorExtensionsRegistry {

	export function getEditorContributions(): INotebookEditorContributionDescription[] {
		return EditorContributionRegistry.INSTANCE.getEditorContributions();
	}

	export function getSomeEditorContributions(ids: string[]): INotebookEditorContributionDescription[] {
		consoleObservableLogger.debug(`>>> Entering getSomeEditorContributions(ids=${ids})`);
		consoleObservableLogger.debug(`<<< Exiting getSomeEditorContributions(ids=${ids})`);
		return EditorContributionRegistry.INSTANCE.getEditorContributions().filter(c => ids.indexOf(c.id) >= 0);
	}
}
