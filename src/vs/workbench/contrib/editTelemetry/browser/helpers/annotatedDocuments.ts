consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IObservable, mapObservableArrayCached, derived, derivedObservableWithCache, observableFromEvent, observableSignalFromEvent, IReader } from '../../../../../base/common/observable.js';
import { isDefined } from '../../../../../base/common/types.js';
import { URI } from '../../../../../base/common/uri.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { EditorResourceAccessor } from '../../../../common/editor.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IDocumentWithAnnotatedEdits, EditSourceData, DocumentWithSourceAnnotatedEdits, CombineStreamedChanges, MinimizeEditsProcessor } from './documentWithAnnotatedEdits.js';
import { ObservableWorkspace, IObservableDocument } from './observableWorkspace.js';

export interface IAnnotatedDocuments {
	readonly documents: IObservable<readonly AnnotatedDocument[]>;
}

export class AnnotatedDocuments extends Disposable implements IAnnotatedDocuments {
	public readonly documents: IObservable<readonly AnnotatedDocument[]>;
	private readonly _states;

	constructor(
		private readonly _workspace: ObservableWorkspace,
		@IInstantiationService private readonly _instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_workspace=${_workspace},_instantiationService=${_instantiationService})`);

		const uriVisibilityProvider = this._instantiationService.createInstance(UriVisibilityProvider);
		consoleObservableLogger.debug(`constructor(_workspace=${_workspace},_instantiationService=${_instantiationService}): uriVisibilityProvider → ${uriVisibilityProvider}`);

		this._states = mapObservableArrayCached(this, this._workspace.documents, (doc, store) => {
			const docIsVisible = derived(reader => uriVisibilityProvider.isVisible(doc.uri, reader));
			consoleObservableLogger.debug(`constructor(_workspace=${_workspace},_instantiationService=${_instantiationService}): docIsVisible → ${docIsVisible}`);
			const wasEverVisible = derivedObservableWithCache<boolean>(this, (reader, lastVal) => lastVal || docIsVisible.read(reader));
			consoleObservableLogger.debug(`constructor(_workspace=${_workspace},_instantiationService=${_instantiationService}): wasEverVisible → ${wasEverVisible}`);
			return wasEverVisible.map(v => v ? store.add(this._instantiationService.createInstance(AnnotatedDocument, doc, docIsVisible)) : undefined);
		});

		this.documents = this._states.map((vals, reader) => vals.map(v => v.read(reader)).filter(isDefined));

		this.documents.recomputeInitiallyAndOnChange(this._store);
	}
}

export class UriVisibilityProvider {
	private readonly visibleUris: IObservable<Map<string, URI>>;

	constructor(
		@IEditorGroupsService private readonly _editorGroupsService: IEditorGroupsService
	) {
		const onDidAddGroupSignal = observableSignalFromEvent(this, this._editorGroupsService.onDidAddGroup);
		consoleObservableLogger.debug(`constructor(_editorGroupsService=${_editorGroupsService}): onDidAddGroupSignal → ${onDidAddGroupSignal}`);
		const onDidRemoveGroupSignal = observableSignalFromEvent(this, this._editorGroupsService.onDidRemoveGroup);
		consoleObservableLogger.debug(`constructor(_editorGroupsService=${_editorGroupsService}): onDidRemoveGroupSignal → ${onDidRemoveGroupSignal}`);
		const groups = derived(this, reader => {
			onDidAddGroupSignal.read(reader);
			onDidRemoveGroupSignal.read(reader);
			return this._editorGroupsService.groups;
		});

		this.visibleUris = mapObservableArrayCached(this, groups, g => {
			const editors = observableFromEvent(this, g.onDidModelChange, () => g.editors);
			return editors.map(e => e.map(editor => EditorResourceAccessor.getCanonicalUri(editor)));
		}).map((editors, reader) => {
			consoleObservableLogger.debug(`constructor(_editorGroupsService=${_editorGroupsService}): editors → ${editors}`);
			const map = new Map<string, URI>();
			consoleObservableLogger.debug(`constructor(_editorGroupsService=${_editorGroupsService}): map → ${map}`);
			for (const urisObs of editors) {
				for (const uri of urisObs.read(reader)) {
					if (isDefined(uri)) {
						map.set(uri.toString(), uri);
						consoleObservableLogger.debug(`<<< Exiting constructor(_editorGroupsService=${_editorGroupsService})`);
					}
				}
			}
			return map;
		});
	}

	public isVisible(uri: URI, reader: IReader): boolean {
		consoleObservableLogger.debug(`>>> Entering isVisible(uri=${uri},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting isVisible(uri=${uri},reader=${reader})`);
		return this.visibleUris.read(reader).has(uri.toString());
	}
}

export class AnnotatedDocument extends Disposable {
	public readonly documentWithAnnotations;

	constructor(
		public readonly document: IObservableDocument,
		public readonly isVisible: IObservable<boolean>,
		@IInstantiationService private readonly _instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(document=${document},isVisible=${isVisible},_instantiationService=${_instantiationService})`);

		let processedDoc: IDocumentWithAnnotatedEdits<EditSourceData> = this._store.add(new DocumentWithSourceAnnotatedEdits(document));
		// Combine streaming edits into one and make edit smaller
		processedDoc = this._store.add(this._instantiationService.createInstance((CombineStreamedChanges<EditSourceData>), processedDoc));
		// Remove common suffix and prefix from edits
		processedDoc = this._store.add(new MinimizeEditsProcessor(processedDoc));

		this.documentWithAnnotations = processedDoc;
		consoleObservableLogger.debug(`constructor(document=${document},isVisible=${isVisible},_instantiationService=${_instantiationService}): this.documentWithAnnotations → ${this.documentWithAnnotations}`);
	}
}
