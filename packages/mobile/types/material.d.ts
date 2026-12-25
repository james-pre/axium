declare namespace androidx.fragment.app {
	class FragmentManager {}

	class FragmentActivity extends android.app.Activity {
		getSupportFragmentManager(): FragmentManager;
	}

	class DialogFragment {
		show(manager: FragmentManager, tag: string | null): void;
	}
}

declare namespace com.google.android.material.datepicker {
	class MaterialPickerOnPositiveButtonClickListener<S> {
		constructor(implementation: { onPositiveButtonClick(selection: S): void });
	}

	class MaterialDatePicker<S> extends androidx.fragment.app.DialogFragment {
		static INPUT_MODE_CALENDAR: number;
		static Builder: typeof MaterialDatePickerBuilder;
		addOnPositiveButtonClickListener(listener: MaterialPickerOnPositiveButtonClickListener<S>): boolean;
		addOnDismissListener(listener: android.content.DialogInterface.OnDismissListener): boolean;
	}

	class MaterialDatePickerBuilder<S> {
		static datePicker(): MaterialDatePickerBuilder<java.lang.Long>;
		setSelection(selection: S): this;
		setTitleText(title: string): this;
		setCalendarConstraints(constraints: CalendarConstraints): this;
		setInputMode(mode: number): this;
		build(): MaterialDatePicker<S>;
	}

	interface DateValidator {}

	class CalendarConstraints {
		static Builder: typeof CalendarConstraintsBuilder;
	}

	class CalendarConstraintsBuilder {
		setStart(month: number): this;
		setEnd(month: number): this;
		setOpenAt(month: number): this;
		setValidator(validator: DateValidator): this;
		build(): CalendarConstraints;
	}

	class DateValidatorPointForward implements DateValidator {
		static from(point: number): DateValidatorPointForward;
	}

	class DateValidatorPointBackward implements DateValidator {
		static before(point: number): DateValidatorPointBackward;
	}

	class CompositeDateValidator implements DateValidator {
		static allOf(validators: java.util.List<DateValidator>): DateValidator;
	}
}

declare namespace com.google.android.material.timepicker {
	class TimeFormat {
		static CLOCK_12H: number;
		static CLOCK_24H: number;
	}

	class MaterialTimePicker extends androidx.fragment.app.DialogFragment {
		static INPUT_MODE_CLOCK: number;
		static Builder: typeof MaterialTimePickerBuilder;
		getHour(): number;
		getMinute(): number;
		addOnPositiveButtonClickListener(listener: android.view.View.OnClickListener): boolean;
		addOnNegativeButtonClickListener(listener: android.view.View.OnClickListener): boolean;
		addOnDismissListener(listener: android.content.DialogInterface.OnDismissListener): boolean;
	}

	class MaterialTimePickerBuilder {
		setTimeFormat(format: number): this;
		setHour(hour: number): this;
		setMinute(minute: number): this;
		setTitleText(title: string): this;
		setNegativeButtonText(text: string): this;
		setInputMode(mode: number): this;
		build(): MaterialTimePicker;
	}
}

declare namespace com.google.android.material.materialswitch {
	class MaterialSwitch extends android.widget.CompoundButton {
		constructor(context: android.content.Context);
		setThumbTintList(colors: android.content.res.ColorStateList): void;
		setTrackTintList(colors: android.content.res.ColorStateList): void;
		setTrackDecorationTintList(colors: android.content.res.ColorStateList): void;
	}
}

// `android` is `com.google.android` inside the namespace
import AndroidProgressBar = android.widget.ProgressBar;

declare namespace com.google.android.material.progressindicator {
	class BaseProgressIndicator extends AndroidProgressBar {
		constructor(context: android.content.Context);
		setIndicatorColor(colors: number[]): void;
		setIndicatorTrackGapSize(size: number): void;
		setProgressCompat(progress: number, animated: boolean): void;
		setTrackColor(color: number): void;
		setTrackCornerRadius(radius: number): void;
		setTrackThickness(thickness: number): void;
	}

	class LinearProgressIndicator extends BaseProgressIndicator {
		setTrackStopIndicatorSize(size: number): void;
	}

	class CircularProgressIndicator extends BaseProgressIndicator {
		setIndicatorInset(inset: number): void;
		setIndicatorSize(size: number): void;
	}
}

declare namespace com.google.android.material.dialog {
	class MaterialAlertDialogBuilder {
		constructor(context: android.content.Context);
		setTitle(title: string): this;
		setSingleChoiceItems(
			items: androidNative.Array<string>,
			checkedItem: number,
			listener: android.content.DialogInterface.OnClickListener
		): this;
		setOnDismissListener(listener: android.content.DialogInterface.OnDismissListener): this;
		show(): android.app.Dialog;
	}
}
