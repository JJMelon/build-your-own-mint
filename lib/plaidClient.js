const { Configuration, PlaidApi, PlaidEnvironments } = require('plaid')

const plaidEnvironment = process.env.PLAID_ENV || 'development'
const plaidBasePaths = {
  development: 'https://development.plaid.com',
  sandbox: PlaidEnvironments.sandbox,
  production: PlaidEnvironments.production
}

if (!plaidBasePaths[plaidEnvironment]) {
  throw new Error(`Unsupported PLAID_ENV: ${plaidEnvironment}`)
}

const configuration = new Configuration({
  basePath: plaidBasePaths[plaidEnvironment],
  baseOptions: {
    headers: {
      'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID,
      'PLAID-SECRET': process.env.PLAID_SECRET
    }
  }
})

module.exports = new PlaidApi(configuration)
