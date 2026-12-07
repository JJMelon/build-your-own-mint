const { google } = require('googleapis')
const moment = require('moment')
const oAuth2Client = require('./googleClient')

oAuth2Client.setCredentials({
  access_token: process.env.SHEETS_ACCESS_TOKEN,
  refresh_token: process.env.SHEETS_REFRESH_TOKEN,
  scope: process.env.SHEETS_SCOPE,
  token_type: process.env.SHEETS_TOKEN_TYPE,
  expiry_date: process.env.SHEETS_EXPIRY_DATE
})

const sheets = google.sheets({
  version: 'v4',
  auth: oAuth2Client
})

exports.updateSheet = async function(updates) {
  const { data } = await new Promise((resolve, reject) => {
    sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: process.env.SHEETS_SHEET_ID,
      resource: {
        valueInputOption: `USER_ENTERED`,
        data: updates.map(p => ({
          range: p.range,
          values: p.values
        }))
      }
    }, (error, response) => {
      if (error) return reject(error)
      resolve(response)
    })
  })
  console.log(`Success! ${data.totalUpdatedCells} cells updated.`)
}

exports.getSpreadsheet = async function() {
  const { data } = await new Promise((resolve, reject) => {
    sheets.spreadsheets.get({
      spreadsheetId: process.env.SHEETS_SHEET_ID,
      includeGridData: false
    }, (error, response) => {
      if (error) return reject(error)
      resolve(response)
    })
  })
  return data
}

exports.getSheetValues = async function(range) {
  const { data } = await new Promise((resolve, reject) => {
    sheets.spreadsheets.values.get({
      spreadsheetId: process.env.SHEETS_SHEET_ID,
      range
    }, (error, response) => {
      if (error) return reject(error)
      resolve(response)
    })
  })
  return data.values || []
}

exports.batchUpdateSpreadsheet = async function(requests) {
  const { data } = await new Promise((resolve, reject) => {
    sheets.spreadsheets.batchUpdate({
      spreadsheetId: process.env.SHEETS_SHEET_ID,
      resource: { requests }
    }, (error, response) => {
      if (error) return reject(error)
      resolve(response)
    })
  })
  return data
}
