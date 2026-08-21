consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { Memento } from '../../../../common/memento.js';
import { chatSessionResourceToId } from '../model/chatUri.js';

export interface IChatTodo {
	id: number;
	title: string;
	status: 'not-started' | 'in-progress' | 'completed';
}

export interface IChatTodoListStorage {
	getTodoList(sessionResource: URI): IChatTodo[];
	setTodoList(sessionResource: URI, todoList: IChatTodo[]): void;
	migrateTodoList(oldSessionResource: URI, newSessionResource: URI): void;
}

export const IChatTodoListService = createDecorator<IChatTodoListService>('chatTodoListService');

export interface IChatTodoListService {
	readonly _serviceBrand: undefined;
	readonly onDidUpdateTodos: Event<URI>;
	getTodos(sessionResource: URI): IChatTodo[];
	setTodos(sessionResource: URI, todos: IChatTodo[]): void;
	migrateTodos(oldSessionResource: URI, newSessionResource: URI): void;
}

export class ChatTodoListStorage implements IChatTodoListStorage {
	private memento: Memento<Record<string, IChatTodo[]>>;

	constructor(@IStorageService storageService: IStorageService) {
		consoleObservableLogger.debug(`>>> Entering constructor(IStorageService=${IStorageService})`);
		this.memento = new Memento('chat-todo-list', storageService);
		consoleObservableLogger.debug(`<<< Exiting constructor(IStorageService=${IStorageService})`);
	}

	private getSessionData(sessionResource: URI): IChatTodo[] {
		consoleObservableLogger.debug(`>>> Entering getSessionData(sessionResource=${sessionResource})`);
		const storage = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`getSessionData(sessionResource=${sessionResource}): storage → ${storage}`);
		return storage[this.toKey(sessionResource)] || [];
	}

	private setSessionData(sessionResource: URI, todoList: IChatTodo[]): void {
		consoleObservableLogger.debug(`>>> Entering setSessionData(sessionResource=${sessionResource},todoList=${todoList})`);
		const storage = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`setSessionData(sessionResource=${sessionResource},todoList=${todoList}): storage → ${storage}`);
		storage[this.toKey(sessionResource)] = todoList;
		this.memento.saveMemento();
		consoleObservableLogger.debug(`<<< Exiting setSessionData(sessionResource=${sessionResource},todoList=${todoList})`);
	}

	getTodoList(sessionResource: URI): IChatTodo[] {
		consoleObservableLogger.debug(`>>> Entering getTodoList(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getTodoList(sessionResource=${sessionResource})`);
		return this.getSessionData(sessionResource);
	}

	setTodoList(sessionResource: URI, todoList: IChatTodo[]): void {
		consoleObservableLogger.debug(`>>> Entering setTodoList(sessionResource=${sessionResource},todoList=${todoList})`);
		this.setSessionData(sessionResource, todoList);
		consoleObservableLogger.debug(`<<< Exiting setTodoList(sessionResource=${sessionResource},todoList=${todoList})`);
	}

	migrateTodoList(oldSessionResource: URI, newSessionResource: URI): void {
		const todos = this.getSessionData(oldSessionResource);
		consoleObservableLogger.debug(`migrateTodoList(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource}): todos → ${todos}`);
		if (todos.length > 0) {
			consoleObservableLogger.debug(`>>> Entering migrateTodoList(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource})`);
			this.setSessionData(newSessionResource, todos);
			// Clear old session data
			const storage = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
			consoleObservableLogger.debug(`migrateTodoList(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource}): storage → ${storage}`);
			delete storage[this.toKey(oldSessionResource)];
			this.memento.saveMemento();
			consoleObservableLogger.debug(`<<< Exiting migrateTodoList(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource})`);
		}
	}

	private toKey(sessionResource: URI): string {
		consoleObservableLogger.debug(`>>> Entering toKey(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting toKey(sessionResource=${sessionResource})`);
		return chatSessionResourceToId(sessionResource);
	}
}

export class ChatTodoListService extends Disposable implements IChatTodoListService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidUpdateTodos = this._register(new Emitter<URI>());
	readonly onDidUpdateTodos = this._onDidUpdateTodos.event;

	private todoListStorage: IChatTodoListStorage;

	constructor(@IStorageService storageService: IStorageService) {
		super();
		this.todoListStorage = new ChatTodoListStorage(storageService);
	}

	getTodos(sessionResource: URI): IChatTodo[] {
		consoleObservableLogger.debug(`>>> Entering getTodos(sessionResource=${sessionResource})`);
		consoleObservableLogger.debug(`<<< Exiting getTodos(sessionResource=${sessionResource})`);
		return this.todoListStorage.getTodoList(sessionResource);
	}

	setTodos(sessionResource: URI, todos: IChatTodo[]): void {
		consoleObservableLogger.debug(`>>> Entering setTodos(sessionResource=${sessionResource},todos=${todos})`);
		this.todoListStorage.setTodoList(sessionResource, todos);
		this._onDidUpdateTodos.fire(sessionResource);
		consoleObservableLogger.debug(`<<< Exiting setTodos(sessionResource=${sessionResource},todos=${todos})`);
	}

	migrateTodos(oldSessionResource: URI, newSessionResource: URI): void {
		consoleObservableLogger.debug(`>>> Entering migrateTodos(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource})`);
		this.todoListStorage.migrateTodoList(oldSessionResource, newSessionResource);
		this._onDidUpdateTodos.fire(newSessionResource);
		consoleObservableLogger.debug(`<<< Exiting migrateTodos(oldSessionResource=${oldSessionResource},newSessionResource=${newSessionResource})`);
	}
}
