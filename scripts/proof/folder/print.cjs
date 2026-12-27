// Prints pages to PDF as Chromium does it. Called by make.py: electron print.cjs <json of [html, file]>
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const list = process.argv[process.argv.length - 1]
app.setPath('userData', list + '.profile')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  for (const [html, file] of JSON.parse(fs.readFileSync(list, 'utf8'))) {
    const page = list + '.html'
    fs.writeFileSync(page, html)
    await win.loadFile(page)
    fs.writeFileSync(file, await win.webContents.printToPDF({ printBackground: true }))
    fs.rmSync(page)
  }
  app.exit(0)
}).catch((e) => { console.error(e); app.exit(1) })
