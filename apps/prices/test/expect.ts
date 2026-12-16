interface Failure {
  readonly kind: string
  readonly message: string
}

interface Failed<F extends Failure> {
  readonly ok: false
  readonly failure: F
}

const expectFailure = <F extends Failure>(result: { readonly ok: true } | Failed<F>): F => {
  if (result.ok) {
    throw new Error('expected a failure')
  }

  return result.failure
}

const expectQuote = <Q, F extends Failure>(
  result: { readonly ok: true; readonly quote: Q } | Failed<F>,
): Q => {
  if (!result.ok) {
    throw new Error(`expected a quote, got ${result.failure.kind}: ${result.failure.message}`)
  }

  return result.quote
}

const expectRates = <R, F extends Failure>(
  result: { readonly ok: true; readonly rates: R } | Failed<F>,
): R => {
  if (!result.ok) {
    throw new Error(`expected rates, got ${result.failure.kind}: ${result.failure.message}`)
  }

  return result.rates
}

export { expectFailure, expectQuote, expectRates }
