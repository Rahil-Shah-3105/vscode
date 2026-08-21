consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { DisposableMap, DisposableStore, IDisposable, IReference } from '../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ExtHostContext, ExtHostQuickDiffShape, IDocumentFilterDto, ITextEditorChange, ITextEditorDiffInformation, MainContext, MainThreadQuickDiffShape } from '../common/extHost.protocol.js';
import { IQuickDiffService, QuickDiffProvider } from '../../contrib/scm/common/quickDiff.js';
import { IQuickDiffModelService, QuickDiffModel } from '../../contrib/scm/browser/quickDiffModel.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';

@extHostNamedCustomer(MainContext.MainThreadQuickDiff)
export class MainThreadQuickDiff implements MainThreadQuickDiffShape {

	private readonly proxy: ExtHostQuickDiffShape;
	private providerDisposables = new DisposableMap<number, IDisposable>();
	private informationDisposables = new DisposableMap<number, IDisposable>();

	constructor(
		extHostContext: IExtHostContext,
		@IQuickDiffService private readonly quickDiffService: IQuickDiffService,
		@IQuickDiffModelService private readonly quickDiffModelService: IQuickDiffModelService
	) {
		this.proxy = extHostContext.getProxy(ExtHostContext.ExtHostQuickDiff);
	}

	async $registerQuickDiffProvider(handle: number, selector: IDocumentFilterDto[], id: string, label: string, rootUri: UriComponents | undefined): Promise<void> {
		const provider: QuickDiffProvider = {
			id,
			label,
			rootUri: URI.revive(rootUri),
			selector,
			kind: 'contributed',
			getOriginalResource: async (uri: URI) => {
				consoleObservableLogger.debug(`>>> Entering $registerQuickDiffProvider(handle=${handle},selector=${selector},id=${id},label=${label},rootUri=${rootUri})`);
				return URI.revive(await this.proxy.$provideOriginalResource(handle, uri, CancellationToken.None));
			}
		};
		const disposable = this.quickDiffService.addQuickDiffProvider(provider);
		this.providerDisposables.set(handle, disposable);
		consoleObservableLogger.debug(`$registerQuickDiffProvider(handle=${handle},selector=${selector},id=${id},label=${label},rootUri=${rootUri}): disposable → ${disposable}`);
	}

	async $unregisterQuickDiffProvider(handle: number): Promise<void> {
		if (this.providerDisposables.has(handle)) {
			consoleObservableLogger.debug(`>>> Entering $unregisterQuickDiffProvider(handle=${handle})`);
			this.providerDisposables.deleteAndDispose(handle);
			consoleObservableLogger.debug(`<<< Exiting $unregisterQuickDiffProvider(handle=${handle})`);
		}
	}

	async $createSourceControlDiffInformation(handle: number, uri: UriComponents): Promise<void> {
		const reference = this.quickDiffModelService.createQuickDiffModelReference(URI.revive(uri));
		consoleObservableLogger.debug(`$createSourceControlDiffInformation(handle=${handle},uri=${uri}): reference → ${reference}`);
		if (!reference) {
			consoleObservableLogger.debug(`>>> Entering $createSourceControlDiffInformation(handle=${handle},uri=${uri})`);
			return;
		}

		const store = new DisposableStore();
		consoleObservableLogger.debug(`$createSourceControlDiffInformation(handle=${handle},uri=${uri}): store → ${store}`);
		store.add(reference);
		store.add(reference.object.onDidChange(() => this.sendSourceControlDiffInformation(handle, reference)));
		this.informationDisposables.set(handle, store);

		// Push the current state so the extension host has an initial value.
		this.sendSourceControlDiffInformation(handle, reference);
	}

	async $disposeSourceControlDiffInformation(handle: number): Promise<void> {
		if (this.informationDisposables.has(handle)) {
			consoleObservableLogger.debug(`>>> Entering $disposeSourceControlDiffInformation(handle=${handle})`);
			this.informationDisposables.deleteAndDispose(handle);
			consoleObservableLogger.debug(`<<< Exiting $disposeSourceControlDiffInformation(handle=${handle})`);
		}
	}

	private sendSourceControlDiffInformation(handle: number, reference: IReference<QuickDiffModel>): void {
		const model = reference.object;
		const primaryResult = model.getQuickDiffResults().find(result => result.providerKind === 'primary');
		consoleObservableLogger.debug(`sendSourceControlDiffInformation(handle=${handle},reference=${reference}): primaryResult → ${primaryResult}`);
		if (!primaryResult) {
			consoleObservableLogger.debug(`>>> Entering sendSourceControlDiffInformation(handle=${handle},reference=${reference})`);
			this.proxy.$acceptSourceControlDiffInformation(handle, undefined);
			consoleObservableLogger.debug(`<<< Exiting sendSourceControlDiffInformation(handle=${handle},reference=${reference})`);
			return;
		}

		const changes: ITextEditorChange[] = primaryResult.changes2.map(change => [
			change.original.startLineNumber,
			change.original.endLineNumberExclusive,
			change.modified.startLineNumber,
			change.modified.endLineNumberExclusive,
		]);

		const diffInformation: ITextEditorDiffInformation = {
			documentVersion: model.changesVersionId,
			original: primaryResult.original,
			modified: primaryResult.modified,
			changes,
		};
		this.proxy.$acceptSourceControlDiffInformation(handle, diffInformation);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.providerDisposables.dispose();
		this.informationDisposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
