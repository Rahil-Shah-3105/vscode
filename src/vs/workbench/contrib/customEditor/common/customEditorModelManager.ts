consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createSingleCallFunction } from '../../../../base/common/functional.js';
import { IReference } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { ICustomEditorModel, ICustomEditorModelManager } from './customEditor.js';

export class CustomEditorModelManager implements ICustomEditorModelManager {

	private readonly _references = new Map<string, {
		readonly viewType: string;
		readonly model: Promise<ICustomEditorModel>;
		counter: number;
	}>();

	public async getAllModels(resource: URI): Promise<ICustomEditorModel[]> {
		const keyStart = `${resource.toString()}@@@`;
		consoleObservableLogger.debug(`getAllModels(resource=${resource}): keyStart → ${keyStart}`);
		const models = [];
		for (const [key, entry] of this._references) {
			consoleObservableLogger.debug(`>>> Entering getAllModels(resource=${resource})`);
			if (key.startsWith(keyStart) && entry.model) {
				models.push(await entry.model);
			consoleObservableLogger.debug(`<<< Exiting getAllModels(resource=${resource})`);
			}
		}
		return models;
	}
	public async get(resource: URI, viewType: string): Promise<ICustomEditorModel | undefined> {
		consoleObservableLogger.debug(`>>> Entering get(resource=${resource},viewType=${viewType})`);
		const key = this.key(resource, viewType);
		const entry = this._references.get(key);
		consoleObservableLogger.debug(`get(resource=${resource},viewType=${viewType}): entry → ${entry}`);
		return entry?.model;
	}

	public tryRetain(resource: URI, viewType: string): Promise<IReference<ICustomEditorModel>> | undefined {
		const key = this.key(resource, viewType);

		const entry = this._references.get(key);
		consoleObservableLogger.debug(`tryRetain(resource=${resource},viewType=${viewType}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering tryRetain(resource=${resource},viewType=${viewType})`);
			consoleObservableLogger.debug(`<<< Exiting key(resource=${resource},viewType=${viewType})`);
			consoleObservableLogger.debug(`<<< Exiting tryRetain(resource=${resource},viewType=${viewType})`);
			return undefined;
		}

		entry.counter++;

		return entry.model.then(model => {
			return {
				object: model,
				dispose: createSingleCallFunction(() => {
					if (--entry.counter <= 0) {
						entry.model.then(x => x.dispose());
						this._references.delete(key);
					}
				}),
			};
		});
	}

	public add(resource: URI, viewType: string, model: Promise<ICustomEditorModel>): Promise<IReference<ICustomEditorModel>> {
		const key = this.key(resource, viewType);
		const existing = this._references.get(key);
		consoleObservableLogger.debug(`add(resource=${resource},viewType=${viewType},model=${model}): existing → ${existing}`);
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering add(resource=${resource},viewType=${viewType},model=${model})`);
			consoleObservableLogger.debug(`>>> Entering key(resource=${resource},viewType=${viewType})`);
			consoleObservableLogger.debug(`<<< Exiting add(resource=${resource},viewType=${viewType},model=${model})`);
			throw new Error('Model already exists');
		}

		this._references.set(key, { viewType, model, counter: 0 });
		return this.tryRetain(resource, viewType)!;
	}

	public disposeAllModelsForView(viewType: string): void {
		for (const [key, value] of this._references) {
			consoleObservableLogger.debug(`>>> Entering disposeAllModelsForView(viewType=${viewType})`);
			if (value.viewType === viewType) {
				value.model.then(x => x.dispose());
				this._references.delete(key);
				consoleObservableLogger.debug(`<<< Exiting disposeAllModelsForView(viewType=${viewType})`);
			}
		}
	}

	public disposeAllModelsForResource(resource: URI): void {
		const keyStart = `${resource.toString()}@@@`;
		consoleObservableLogger.debug(`disposeAllModelsForResource(resource=${resource}): keyStart → ${keyStart}`);
		for (const [key, value] of this._references) {
			consoleObservableLogger.debug(`>>> Entering disposeAllModelsForResource(resource=${resource})`);
			if (key.startsWith(keyStart)) {
				value.model.then(x => x.dispose());
				this._references.delete(key);
				consoleObservableLogger.debug(`<<< Exiting disposeAllModelsForResource(resource=${resource})`);
			}
		}
	}

	private key(resource: URI, viewType: string): string {
		consoleObservableLogger.debug(`>>> Entering key(resource=${resource},viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting key(resource=${resource},viewType=${viewType})`);
		return `${resource.toString()}@@@${viewType}`;
	}
}
