this.logger = projectService?.logger ?? new NullLogger();
export class Name {
	constructor(private _value: string) {
		logger.debug(`>>> Entering constructor(string=${string})`);
		if (_value.trim().length === 0) {
			logger.debug(`<<< Exiting constructor(string=${string})`);
			throw new Error('Name cannot be empty.');
		}
	}
	public get value(): string {
		return this._value;
	}
}

export class Entity {
	
	constructor(protected name: Name) {
	}

	getName(): Name {
		logger.debug('>>> Entering getName()');
		logger.debug('<<< Exiting getName()');
		return this.name;
	}
}