declare namespace android.app.job {
	class JobInfo {
		static readonly NETWORK_TYPE_NONE: number;
		static readonly NETWORK_TYPE_ANY: number;
		static readonly NETWORK_TYPE_UNMETERED: number;
	}

	namespace JobInfo {
		class Builder {
			constructor(jobId: number, service: android.content.ComponentName);
			setRequiredNetworkType(type: number): this;
			setPersisted(isPersisted: boolean): this;
			/** @param interval In milliseconds */
			setPeriodic(interval: number): this;
			setRequiresBatteryNotLow(isRequired: boolean): this;
			build(): JobInfo;
		}
	}

	class JobParameters {
		getJobId(): number;
	}

	class JobScheduler {
		static class: java.lang.Class<JobScheduler>;
		schedule(job: JobInfo): number;
		cancel(jobId: number): void;
		getPendingJob(jobId: number): JobInfo | null;
	}

	abstract class JobService extends android.app.Service {
		abstract onStartJob(parameters: JobParameters): boolean;
		abstract onStopJob(parameters: JobParameters): boolean;
		jobFinished(parameters: JobParameters, wantsReschedule: boolean): void;
		onBind(intent: android.content.Intent): android.os.IBinder;
	}
}
