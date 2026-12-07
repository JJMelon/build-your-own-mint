require('dotenv').config()

const client = require('../lib/plaidClient')
const {
  updateSheet,
  getSpreadsheet,
  getSheetValues,
  batchUpdateSpreadsheet
} = require('../lib/update')

const accountTokens = {
  principal: process.env.PLAID_TOKEN_principal,
  ally: process.env.PLAID_TOKEN_ally,
  schwab: process.env.PLAID_TOKEN_schwab
}

function requireToken(account) {
  if (!accountTokens[account]) {
    throw new Error(`Missing PLAID_TOKEN_${account} in .env`)
  }
  return accountTokens[account]
}

async function getAccounts(account) {
  const { data } = await client.accountsGet({
    access_token: requireToken(account)
  })
  return data.accounts
}

async function getOptionalBalance(account, predicate, label, includeAvailableCash = false) {
  try {
    const accounts = await getAccounts(account)
    return balanceFor(accounts, predicate, label, includeAvailableCash)
  } catch (error) {
    const details = error.response ? error.response.data : error
    console.error(`Skipping ${label} balance:`, details)
    return ''
  }
}

function balanceFor(accounts, predicate, label, includeAvailableCash = false) {
  const account = accounts.find(predicate)
  if (!account) {
    throw new Error(`Could not find ${label} account in Plaid response`)
  }
  const current = account.balances.current ?? 0
  const availableCash = account.balances.available ?? 0
  return includeAvailableCash ? current + availableCash : current || availableCash
}

function quoteSheet(title) {
  return `'${title.replace(/'/g, "''")}'`
}

async function ensureSheets() {
  let spreadsheet = await getSpreadsheet()
  let summary = spreadsheet.sheets.find(sheet => sheet.properties.title === 'Summary')

  if (!summary) {
    summary = spreadsheet.sheets[0]
    await batchUpdateSpreadsheet([{
      updateSheetProperties: {
        properties: { sheetId: summary.properties.sheetId, title: 'Summary' },
        fields: 'title'
      }
    }])
  }

  spreadsheet = await getSpreadsheet()
  summary = spreadsheet.sheets.find(sheet => sheet.properties.title === 'Summary')
  let history = spreadsheet.sheets.find(sheet => sheet.properties.title === 'Balance History')

  if (!history) {
    await batchUpdateSpreadsheet([{
      addSheet: { properties: { title: 'Balance History' } }
    }])
    spreadsheet = await getSpreadsheet()
    history = spreadsheet.sheets.find(sheet => sheet.properties.title === 'Balance History')
  }

  return { summary, history }
}

function chartSource(sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex) {
  return {
    sheetId,
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex
  }
}

function formatRange(sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex, format, fields) {
  return {
    repeatCell: {
      range: { sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex },
      cell: { userEnteredFormat: format },
      fields: `userEnteredFormat(${fields})`
    }
  }
}

async function updateSummary(summary, history, balances, updatedAt, historyRows) {
  const summaryId = summary.properties.sheetId
  const historyId = history.properties.sheetId
  const summaryTitle = quoteSheet(summary.properties.title)
  const historyTitle = quoteSheet(history.properties.title)
  const historyEndRow = historyRows.length + 1
  const chartRequests = (summary.charts || []).map(chart => ({
    deleteEmbeddedObject: { objectId: chart.chartId }
  }))

  await updateSheet([
    {
      range: `${summaryTitle}!A1:B8`,
      values: [
        ['Net worth', ''],
        ['', ''],
        ...balances,
        ['', ''],
        ['Updated', updatedAt]
      ]
    },
    {
      range: `${historyTitle}!A1:E${historyEndRow}`,
      values: [
        ['Date', ...balances.map(([label]) => label)],
        ...historyRows
      ]
    }
  ])

  await batchUpdateSpreadsheet([
    ...chartRequests,
    { mergeCells: { range: { sheetId: summaryId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 2 }, mergeType: 'MERGE_ALL' } },
    { updateDimensionProperties: { range: { sheetId: summaryId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 170 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: summaryId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 135 }, fields: 'pixelSize' } },
    formatRange(summaryId, 0, 1, 0, 2, { backgroundColor: { red: 0, green: 0.56, blue: 0.51 }, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 16 }, horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE' }, 'backgroundColor,textFormat,horizontalAlignment,verticalAlignment'),
    formatRange(summaryId, 2, 6, 0, 2, { backgroundColor: { red: 1, green: 1, blue: 1 }, textFormat: { foregroundColor: { red: 0, green: 0.35, blue: 0.32 }, fontSize: 11 }, verticalAlignment: 'MIDDLE' }, 'backgroundColor,textFormat,verticalAlignment'),
    formatRange(summaryId, 2, 6, 1, 2, { numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00;-$#,##0.00' }, horizontalAlignment: 'RIGHT' }, 'numberFormat,horizontalAlignment'),
    formatRange(summaryId, 7, 8, 0, 2, { backgroundColor: { red: 0.88, green: 0.98, blue: 0.96 }, textFormat: { foregroundColor: { red: 0, green: 0.35, blue: 0.32 }, italic: true } }, 'backgroundColor,textFormat'),
    formatRange(historyId, 0, 1, 0, 5, { backgroundColor: { red: 0, green: 0.56, blue: 0.51 }, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true } }, 'backgroundColor,textFormat'),
    formatRange(historyId, 1, historyEndRow, 1, 5, { numberFormat: { type: 'CURRENCY', pattern: '$#,##0.00;-$#,##0.00' } }, 'numberFormat'),
    {
      addChart: {
        chart: {
          spec: {
            title: 'Current balances',
            backgroundColorStyle: { rgbColor: { red: 0.91, green: 0.99, blue: 0.98 } },
            pieChart: {
              legendPosition: 'RIGHT_LEGEND',
              pieHole: 0.45,
              domain: { sourceRange: { sources: [chartSource(summaryId, 2, 6, 0, 1)] } },
              series: { sourceRange: { sources: [chartSource(summaryId, 2, 6, 1, 2)] } }
            }
          },
          position: { overlayPosition: { anchorCell: { sheetId: summaryId, rowIndex: 9, columnIndex: 0 }, widthPixels: 620, heightPixels: 300 } }
        }
      }
    },
    {
      addChart: {
        chart: {
          spec: {
            title: 'Balance over time',
            backgroundColorStyle: { rgbColor: { red: 0.91, green: 0.99, blue: 0.98 } },
            basicChart: {
              chartType: 'LINE',
              legendPosition: 'BOTTOM_LEGEND',
              headerCount: 1,
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Date' },
                { position: 'LEFT_AXIS', title: 'Balance' }
              ],
              domains: [{ domain: { sourceRange: { sources: [chartSource(historyId, 0, historyEndRow, 0, 1)] } } }],
              series: balances.map(([, label], index) => ({
                series: {
                  sourceRange: { sources: [chartSource(historyId, 0, historyEndRow, index + 1, index + 2)] }
                }
              }))
            }
          },
          position: { overlayPosition: { anchorCell: { sheetId: summaryId, rowIndex: 27, columnIndex: 0 }, widthPixels: 620, heightPixels: 320 } }
        }
      }
    }
  ])
}

;(async () => {
  const principalBalance = await getOptionalBalance(
    'principal',
    () => true,
    'Principal 401k'
  )
  const allyAccounts = await getAccounts('ally')
  const schwabAccounts = await getAccounts('schwab')

  const balances = [
    ['Principal 401k', principalBalance],
    ['Ally checking', balanceFor(allyAccounts, account => account.subtype === 'checking', 'Ally checking')],
    ['Ally savings', balanceFor(allyAccounts, account => account.subtype === 'savings', 'Ally savings')],
    ['Schwab Roth IRA', balanceFor(schwabAccounts, account => account.subtype === 'roth', 'Schwab Roth IRA', true)]
  ]
  const updatedAt = new Date()
  const date = updatedAt.toISOString().slice(0, 10)
  const { summary, history } = await ensureSheets()
  const historyTitle = quoteSheet(history.properties.title)
  const existingHistory = await getSheetValues(`${historyTitle}!A2:E`)
  const historyRows = existingHistory.filter(row => row.length > 0)
  const todayIndex = historyRows.findIndex(row => row[0] === date)
  const historyRow = [date, ...balances.map(([, value]) => value)]

  if (todayIndex === -1) {
    historyRows.push(historyRow)
  } else {
    historyRows[todayIndex] = historyRow
  }

  await updateSummary(summary, history, balances, updatedAt.toISOString(), historyRows)
  console.log(`Summary updated for ${date}.`)
})().catch(error => {
  const details = error.response ? error.response.data : error
  console.error('Balance update failed:', details)
  process.exitCode = 1
})