import * as locales from '@james-pre/locales';
import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';

export const UploadSize = z.coerce.bigint().nonnegative();
export const UploadName = z.string().nonempty().max(255);

export const UploadInit = z.object({
	name: UploadName,
	size: UploadSize,
	type: z.string(),
	hash: z.hex().nullish(),
});
export interface UploadInit extends z.infer<typeof UploadInit> {}

export const UploadConfig = z
	.object({
		/** Where to put in-progress chunked uploads */
		temp_dir: z.string(),
		/** How long an in-progress upload can go without receiving data before it times out */
		timeout: zt.duration().gt({ seconds: 0 }),
	})
	.register(locales.zod, { prefix: 'upload_config' });
export interface UploadConfig extends z.infer<typeof UploadConfig> {}
