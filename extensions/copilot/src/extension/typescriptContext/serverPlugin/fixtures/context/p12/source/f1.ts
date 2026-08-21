this.logger = projectService?.logger ?? new NullLogger();
export class Person {
	private age: number;

	constructor(age: number = 10) {
		logger.debug(`>>> Entering constructor(age=${age})`);
		this.age = age;
	}

	public getAlter(): number {
		logger.debug('>>> Entering getAlter()');
		logger.debug('<<< Exiting getAlter()');
		return this.age;
	}
}

export function getAge(person: Person): number {
	logger.debug(`>>> Entering getAge(person=${person})`);
	logger.debug(`<<< Exiting getAge(person=${person})`);
	return person.getAlter();
}