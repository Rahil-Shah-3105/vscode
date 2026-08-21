this.logger = projectService?.logger ?? new NullLogger();
import { Person } from './f1';

function main(): void {
	logger.debug('>>> Entering main()');
	logger.debug('<<< Exiting main()');
	const person: Person = new Person();

}