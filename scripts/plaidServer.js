const dotenv = require('dotenv')
dotenv.config()

const account = process.argv[2]
if (!account) {
  throw new Error('An account name must be provided.')
}

const fs = require('fs')
const util = require('util')
const path = require('path')
const moment = require('moment')
const express = require('express')
const bodyParser = require('body-parser')
const client = require('../lib/plaidClient')
const saveEnv = require('./saveEnv')

const app = express()
app.use(express.static(path.resolve(__dirname)))
app.set('view engine', 'ejs')
app.use(bodyParser.urlencoded({
  extended: false
}))
app.use(bodyParser.json())

app.get('/', (req, res, next) => {
  res.render(path.resolve(__dirname, 'plaid.ejs'), {
    PLAID_ACCOUNT: account
  })
})

const APP_PORT = 8080
let PUBLIC_TOKEN = null
let ITEM_ID = null
let ACCESS_TOKEN = null

function saveAccessToken(token) {
  console.log()
  console.log(`Saving access token for account "${account}": ${token}`)
  saveEnv({
    [`PLAID_TOKEN_${account}`]: token
  })
  console.log('Saved.')
  console.log()
}

// Exchange token flow - exchange a Link public_token for
// an API access_token
// https://plaid.com/docs/#exchange-token-flow
app.post('/create_link_token', async function(request, response) {
  try {
    const { data } = await client.linkTokenCreate({
      user: { client_user_id: account },
      client_name: 'Build Your Own Mint',
      products: ['transactions'],
      country_codes: ['US'],
      language: 'en'
    })
    response.json({ link_token: data.link_token })
  } catch (error) {
    prettyPrintResponse(error.response ? error.response.data : error)
    response.status(500).json({ error: error.response ? error.response.data : error.message })
  }
})

app.post('/get_access_token', async function(request, response) {
  try {
    PUBLIC_TOKEN = request.body.public_token
    const { data: tokenResponse } = await client.itemPublicTokenExchange({
      public_token: PUBLIC_TOKEN
    })
    ACCESS_TOKEN = tokenResponse.access_token
    saveAccessToken(ACCESS_TOKEN)
    ITEM_ID = tokenResponse.item_id
    prettyPrintResponse(tokenResponse)
    response.json({ access_token: ACCESS_TOKEN, item_id: ITEM_ID, error: null })
  } catch (error) {
    prettyPrintResponse(error.response ? error.response.data : error)
    response.status(500).json({ error: error.response ? error.response.data : error.message })
  }
});


// Retrieve Transactions for an Item
// https://plaid.com/docs/#transactions
app.get('/transactions', async function(request, response) {
  // Pull transactions for the Item for the last 30 days
  const startDate = moment().subtract(30, 'days').format('YYYY-MM-DD')
  const endDate = moment().format('YYYY-MM-DD')
  try {
    const { data: transactionsResponse } = await client.transactionsGet({
      access_token: ACCESS_TOKEN,
      start_date: startDate,
      end_date: endDate,
      options: { count: 250, offset: 0 }
    })
    prettyPrintResponse(transactionsResponse)
    response.json({ error: null, transactions: transactionsResponse })
  } catch (error) {
    prettyPrintResponse(error.response ? error.response.data : error)
    response.status(500).json({ error: error.response ? error.response.data : error.message })
  }
});

// Retrieve Identity for an Item
// https://plaid.com/docs/#identity
app.get('/identity', async function(request, response) {
  try {
    const { data } = await client.identityGet({ access_token: ACCESS_TOKEN })
    prettyPrintResponse(data)
    response.json({ error: null, identity: data })
  } catch (error) {
    sendPlaidError(response, error)
  }
});

// Retrieve real-time Balances for each of an Item's accounts
// https://plaid.com/docs/#balance
app.get('/balance', async function(request, response) {
  try {
    const { data } = await client.accountsBalanceGet({ access_token: ACCESS_TOKEN })
    prettyPrintResponse(data)
    response.json({ error: null, balance: data })
  } catch (error) {
    sendPlaidError(response, error)
  }
});

// Retrieve an Item's accounts
// https://plaid.com/docs/#accounts
app.get('/accounts', async function(request, response) {
  try {
    const { data } = await client.accountsGet({ access_token: ACCESS_TOKEN })
    prettyPrintResponse(data)
    response.json({ error: null, accounts: data })
  } catch (error) {
    sendPlaidError(response, error)
  }
});

// Retrieve ACH or ETF Auth data for an Item's accounts
// https://plaid.com/docs/#auth
app.get('/auth', async function(request, response) {
  try {
    const { data } = await client.authGet({ access_token: ACCESS_TOKEN })
    prettyPrintResponse(data)
    response.json({ error: null, auth: data })
  } catch (error) {
    sendPlaidError(response, error)
  }
});

// Create and then retrieve an Asset Report for one or more Items. Note that an
// Asset Report can contain up to 100 items, but for simplicity we're only
// including one Item here.
// https://plaid.com/docs/#assets
app.get('/assets', async function(request, response) {
  // You can specify up to two years of transaction history for an Asset
  // Report.
  var daysRequested = 10;

  // The `options` object allows you to specify a webhook for Asset Report
  // generation, as well as information that you want included in the Asset
  // Report. All fields are optional.
  var options = {
    client_report_id: 'Custom Report ID #123',
    // webhook: 'https://your-domain.tld/plaid-webhook',
    user: {
      client_user_id: 'Custom User ID #456',
      first_name: 'Alice',
      middle_name: 'Bobcat',
      last_name: 'Cranberry',
      ssn: '123-45-6789',
      phone_number: '555-123-4567',
      email: 'alice@example.com',
    },
  };
  try {
    const { data } = await client.assetReportCreate({
      access_tokens: [ACCESS_TOKEN],
      days_requested: daysRequested,
      options
    })
    prettyPrintResponse(data)
    respondWithAssetReport(20, data.asset_report_token, client, response)
  } catch (error) {
    sendPlaidError(response, error)
  }
});

// Retrieve information about an Item
// https://plaid.com/docs/#retrieve-item
app.get('/item', async function(request, response) {
  // Pull the Item - this includes information about available products,
  // billed products, webhook information, and more.
  try {
    const { data: itemResponse } = await client.itemGet({ access_token: ACCESS_TOKEN })
    const { data: institutionResponse } = await client.institutionsGetById({
      institution_id: itemResponse.item.institution_id,
      country_codes: ['US']
    })
    prettyPrintResponse(itemResponse)
    response.json({
      item: itemResponse.item,
      institution: institutionResponse.institution
    })
  } catch (error) {
    sendPlaidError(response, error)
  }
});

var server = app.listen(APP_PORT, function() {
  console.log(`Server started at http://localhost:${APP_PORT}`);
});

var prettyPrintResponse = response => {
  console.log(util.inspect(response, {colors: true, depth: 4}));
};

var sendPlaidError = (response, error) => {
  const details = error.response ? error.response.data : error
  prettyPrintResponse(details)
  response.status(500).json({ error: details })
}

// This is a helper function to poll for the completion of an Asset Report and
// then send it in the response to the client. Alternatively, you can provide a
// webhook in the `options` object in your `/asset_report/create` request to be
// notified when the Asset Report is finished being generated.
var respondWithAssetReport = (
  numRetriesRemaining,
  assetReportToken,
  client,
  response,
) => {
  if (numRetriesRemaining == 0) {
    return response.json({
      error: 'Timed out when polling for Asset Report',
    });
  }

  client.assetReportGet({ asset_report_token: assetReportToken })
    .then(({ data: assetReportGetResponse }) => client.assetReportPdfGet({
      asset_report_token: assetReportToken
    }).then(({ data: pdf }) => response.json({
      error: null,
      json: assetReportGetResponse.report,
      pdf: Buffer.from(pdf).toString('base64')
    })))
    .catch(error => {
      const details = error.response ? error.response.data : error
      if (details.error_code === 'PRODUCT_NOT_READY') {
        setTimeout(
          () => respondWithAssetReport(--numRetriesRemaining, assetReportToken, client, response),
          1000
        )
        return
      }
      sendPlaidError(response, error)
    })
};

app.post('/set_access_token', async function(request, response) {
  ACCESS_TOKEN = request.body.access_token;
  try {
    const { data: itemResponse } = await client.itemGet({ access_token: ACCESS_TOKEN })
    response.json({
      item_id: itemResponse.item.item_id,
      error: false,
    });
  } catch (error) {
    sendPlaidError(response, error)
  }
});
