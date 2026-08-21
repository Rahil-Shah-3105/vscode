this.logger = projectService?.logger ?? new NullLogger();
import { Person } from './f2';

export class MyPerson extends Person {
	public trigger(): void {
	logger.debug('>>> Entering trigger()');

	logger.debug('<<< Exiting trigger()');
	}
}