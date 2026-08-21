this.logger = projectService?.logger ?? new NullLogger();
export class Age {
	constructor(private _value: number) {
		logger.debug(`>>> Entering constructor(number=${number})`);
		if (_value < 0 || _value > 150) {
			logger.debug(`<<< Exiting constructor(number=${number})`);
			throw new Error('Age must be between 0 and 150.');
		}
	}
	public get value(): number {
		return this._value;
	}
}

export class Person {
	constructor(private name: string, private age: Age) {
	}
	public getName(): string {
		logger.debug('>>> Entering getName()');
		logger.debug('<<< Exiting getName()');
		return this.name;
	}
	public getAge(): Age {
		logger.debug('>>> Entering getAge()');
		logger.debug('<<< Exiting getAge()');
		return this.age;
	}
}