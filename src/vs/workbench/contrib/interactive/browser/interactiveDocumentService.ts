consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const IInteractiveDocumentService = createDecorator<IInteractiveDocumentService>('IInteractiveDocumentService');

export interface IInteractiveDocumentService {
	readonly _serviceBrand: undefined;
	readonly onWillAddInteractiveDocument: Event<{ notebookUri: URI; inputUri: URI; languageId: string }>;
	readonly onWillRemoveInteractiveDocument: Event<{ notebookUri: URI; inputUri: URI }>;
	willCreateInteractiveDocument(notebookUri: URI, inputUri: URI, languageId: string): void;
	willRemoveInteractiveDocument(notebookUri: URI, inputUri: URI): void;
}

export class InteractiveDocumentService extends Disposable implements IInteractiveDocumentService {
	declare readonly _serviceBrand: undefined;
	private readonly _onWillAddInteractiveDocument = this._register(new Emitter<{ notebookUri: URI; inputUri: URI; languageId: string }>());
	onWillAddInteractiveDocument = this._onWillAddInteractiveDocument.event;
	private readonly _onWillRemoveInteractiveDocument = this._register(new Emitter<{ notebookUri: URI; inputUri: URI }>());
	onWillRemoveInteractiveDocument = this._onWillRemoveInteractiveDocument.event;

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	willCreateInteractiveDocument(notebookUri: URI, inputUri: URI, languageId: string) {
		consoleObservableLogger.debug(`>>> Entering willCreateInteractiveDocument(notebookUri=${notebookUri},inputUri=${inputUri},languageId=${languageId})`);
		this._onWillAddInteractiveDocument.fire({
			notebookUri,
			inputUri,
			languageId
		});
		consoleObservableLogger.debug(`<<< Exiting willCreateInteractiveDocument(notebookUri=${notebookUri},inputUri=${inputUri},languageId=${languageId})`);
	}

	willRemoveInteractiveDocument(notebookUri: URI, inputUri: URI) {
		consoleObservableLogger.debug(`>>> Entering willRemoveInteractiveDocument(notebookUri=${notebookUri},inputUri=${inputUri})`);
		this._onWillRemoveInteractiveDocument.fire({
			notebookUri,
			inputUri
		});
		consoleObservableLogger.debug(`<<< Exiting willRemoveInteractiveDocument(notebookUri=${notebookUri},inputUri=${inputUri})`);
	}
}
