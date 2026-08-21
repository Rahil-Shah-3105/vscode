/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '../../../../base/browser/dom.js';
import { DisposableStore, IReference } from '../../../../base/common/lifecycle.js';
import * as marked from '../../../../base/common/marked/marked.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Schemas } from '../../../../base/common/network.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ITextEditorModel, ITextModelService } from '../../../../editor/common/services/resolverService.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { EditorInputCapabilities, IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { EditorModel } from '../../../common/editor/editorModel.js';
import { markedGfmHeadingIdPlugin } from '../../markdown/browser/markedGfmHeadingIdPlugin.js';
import { moduleToContent } from '../common/walkThroughContentProvider.js';

class WalkThroughModel extends EditorModel {

	constructor(
		private mainRef: string,
		private snippetRefs: IReference<ITextEditorModel>[]
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(mainRef=${mainRef},snippetRefs=${snippetRefs})`);
	}

	get main() {
		consoleObservableLogger.debug('>>> Entering main()');
		consoleObservableLogger.debug('<<< Exiting main()');
		return this.mainRef;
	}

	get snippets() {
		consoleObservableLogger.debug('>>> Entering snippets()');
		consoleObservableLogger.debug('<<< Exiting snippets()');
		return this.snippetRefs.map(snippet => snippet.object);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.snippetRefs.forEach(ref => ref.dispose());
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
		consoleObservableLogger.debug(`dispose(): this.promise → ${this.promise}`);
	}
}

export interface WalkThroughInputOptions {
	readonly typeId: string;
	readonly name: string;
	readonly description?: string;
	readonly resource: URI;
	readonly telemetryFrom: string;
	readonly onReady?: (container: HTMLElement, contentDisposables: DisposableStore) => void;
	readonly layout?: (dimension: Dimension) => void;
}

export class WalkThroughInput extends EditorInput {

	override get capabilities(): EditorInputCapabilities {
		return EditorInputCapabilities.Singleton | super.capabilities;
	}

	private promise: Promise<WalkThroughModel> | null = null;

	private maxTopScroll = 0;
	private maxBottomScroll = 0;

	get resource() { return this.options.resource; }

	constructor(
		private readonly options: WalkThroughInputOptions,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ITextModelService private readonly textModelResolverService: ITextModelService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},instantiationService=${instantiationService},textModelResolverService=${textModelResolverService})`);
	}

	override get typeId(): string {
		return this.options.typeId;
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return this.options.name;
	}

	override getDescription(): string {
		consoleObservableLogger.debug('>>> Entering getDescription()');
		consoleObservableLogger.debug('<<< Exiting getDescription()');
		return this.options.description || '';
	}

	getTelemetryFrom(): string {
		consoleObservableLogger.debug('>>> Entering getTelemetryFrom()');
		consoleObservableLogger.debug('<<< Exiting getTelemetryFrom()');
		return this.options.telemetryFrom;
	}

	override getTelemetryDescriptor(): { [key: string]: unknown } {
		consoleObservableLogger.debug('>>> Entering getTelemetryDescriptor()');
		const descriptor = super.getTelemetryDescriptor();
		consoleObservableLogger.debug(`getTelemetryDescriptor(): descriptor → ${descriptor}`);
		descriptor['target'] = this.getTelemetryFrom();
		/* __GDPR__FRAGMENT__
			"EditorTelemetryDescriptor" : {
				"target" : { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
			}
		*/
		consoleObservableLogger.debug('<<< Exiting getTelemetryDescriptor()');
		return descriptor;
	}

	get onReady() {
		consoleObservableLogger.debug('>>> Entering onReady()');
		consoleObservableLogger.debug('<<< Exiting onReady()');
		return this.options.onReady;
	}

	get layout() {
		consoleObservableLogger.debug('>>> Entering layout()');
		consoleObservableLogger.debug('<<< Exiting layout()');
		return this.options.layout;
	}

	override resolve(): Promise<WalkThroughModel> {
		if (!this.promise) {
			consoleObservableLogger.debug('>>> Entering resolve()');
			this.promise = moduleToContent(this.instantiationService, this.options.resource)
				.then(content => {
					if (this.resource.path.endsWith('.html')) {
						return new WalkThroughModel(content, []);
					}

					const snippets: Promise<IReference<ITextEditorModel>>[] = [];
					let i = 0;
					const renderer = new marked.marked.Renderer();
					consoleObservableLogger.debug(`resolve(): renderer → ${renderer}`);
					renderer.code = ({ lang }: marked.Tokens.Code) => {
						i++;
						const resource = this.options.resource.with({ scheme: Schemas.walkThroughSnippet, fragment: `${i}.${lang}` });
						snippets.push(this.textModelResolverService.createModelReference(resource));
						return `<div id="snippet-${resource.fragment}" class="walkThroughEditorContainer" ></div>`;
					};

					const m = new marked.Marked({ renderer }, markedGfmHeadingIdPlugin());
					consoleObservableLogger.debug(`resolve(): m → ${m}`);
					content = m.parse(content, { async: false });
					return Promise.all(snippets)
						.then(refs => new WalkThroughModel(content, refs));
			consoleObservableLogger.debug('<<< Exiting resolve()');
				});
		}

		return this.promise;
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		if (super.matches(otherInput)) {
			consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
			consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
			return true;
		}

		if (otherInput instanceof WalkThroughInput) {
			return isEqual(otherInput.options.resource, this.options.resource);
		}

		return false;
	}

	override dispose(): void {
		if (this.promise) {
			this.promise.then(model => model.dispose());
			this.promise = null;
		}

		super.dispose();
	}

	public relativeScrollPosition(topScroll: number, bottomScroll: number) {
		consoleObservableLogger.debug(`>>> Entering relativeScrollPosition(topScroll=${topScroll},bottomScroll=${bottomScroll})`);
		this.maxTopScroll = Math.max(this.maxTopScroll, topScroll);
		this.maxBottomScroll = Math.max(this.maxBottomScroll, bottomScroll);
	}
}
