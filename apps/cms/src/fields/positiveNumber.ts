const positiveNumber =
  (label: string, { required }: { readonly required: boolean }) =>
  (value: unknown): string | true => {
    if (value === null || value === undefined) {
      return required ? `${label} is required.` : true
    }

    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      return `${label} must be a finite number greater than zero.`
    }

    return true
  }

export { positiveNumber }
