import { AlertCircle } from "lucide-react";

type PublicFormFieldProps = {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  type?: "date" | "text" | "email" | "tel" | "password" | "url";
  inputMode?:
    | "decimal"
    | "email"
    | "numeric"
    | "search"
    | "tel"
    | "text"
    | "url";
  required?: boolean;
  helpText?: string;
  error?: string | null;
  autoComplete?: string;
  readOnly?: boolean;
};

export function PublicFormField({
  label,
  name,
  value,
  onChange,
  onBlur,
  placeholder,
  type = "text",
  inputMode,
  required = false,
  helpText,
  error,
  autoComplete,
  readOnly = false,
}: PublicFormFieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={name} className="text-[13px] font-medium text-[#536170]">
        {label}
        {required ? <span className="ml-0.5 text-[#E5484D]">*</span> : null}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        autoComplete={autoComplete}
        readOnly={readOnly}
        className={`h-[44px] w-full rounded-xl border px-3.5 text-[14px] text-[#172033] placeholder:text-[#94A3B8] transition-all focus:outline-none focus:ring-2 sm:h-[42px] ${
          error
            ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
            : "border-[#DCE3EA] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
        } ${
          readOnly ? "bg-[#F8FAFC] text-[#536170]" : "bg-white"
        }`}
      />
      {helpText && !error ? (
        <p className="text-[11.5px] text-[#7A8696]">{helpText}</p>
      ) : null}
      {error ? (
        <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
          <AlertCircle className="size-3" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
