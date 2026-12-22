# Whole or not at all (Ensemble 8.6).
#
# Before: the old version was moved away file by file, and only then were the new files copied into place: some 31,000
# of them, four times over. "Restart now" took minutes, and whatever went wrong in between left half an app.
#
# Now the new version is unpacked next to the installed one ("ensemble.next"), every file is checked, and two folders
# change names. Until then nothing of the installed version is touched. It stays as "ensemble.old" until the new one
# has opened its window (src/main/update-ready.ts removes it); when the new one ends before that, the old one comes back.
#
#   Ensemble-Setup-x.exe /S --prepare    unpacks and checks only, while Ensemble runs. The update after it only swaps.
#
# While the folders change names there is a moment without an "ensemble" folder. Should the power go just then, a line
# left with Windows puts the old one back at the next sign-in (ensembleWayBack).
#
# What cannot be swapped (the folder is a link, or something holds it open) goes the builder's own way, file by file,
# with the checks of setup-room.nsh. scripts/check-windows-swap.mjs runs all of it with a stand-in app.

!include WordFunc.nsh
!insertmacro VersionCompare

!macro ensembleSwapVars
  Var /GLOBAL ensNext
  Var /GLOBAL ensOld
  Var /GLOBAL ensReady
  Var /GLOBAL ensPrepare
  Var /GLOBAL ensTries
  Var /GLOBAL ensKeepLinks
  Var /GLOBAL ensWas
  Var /GLOBAL ensProcess
  Var /GLOBAL ensLog
  Var /GLOBAL ensBegan
!macroend

# One line in "setup-log.txt" next to the kept installer, for the day an update goes wrong. It stays on this computer
# and holds steps and times only; each run starts it again.
!macro ensembleNote TEXT
  Push $R9
  ClearErrors
  FileOpen $R9 "$ensLog" a
  ${ifNot} ${Errors}
    FileSeek $R9 0 END
    Push $R8
    System::Call 'kernel32::GetTickCount()i.R8'
    IntOp $R8 $R8 - $ensBegan
    FileWrite $R9 "$R8 ms  ${TEXT}$\r$\n"
    Pop $R8
    FileClose $R9
  ${endIf}
  ClearErrors
  Pop $R9
!macroend

# Says in the window what is happening, when there is one (setup-window.nsh).
!macro ensembleSay TEXT
  ${ifNot} ${Silent}
  ${andIf} $ensStatus != ""
    SendMessage $ensStatus ${WM_SETTEXT} 0 "STR:${TEXT}"
  ${endIf}
!macroend

# The way back from a swap that was cut off, noted with Windows before the first folder is moved and taken away once the
# app is in its place. At the next sign-in it gives "ensemble.old" its name back, and only when there is no "ensemble"
# folder and the old one has its program and its code: a version that is in place is never touched, and running it again
# does nothing. "ren" cannot write over a folder either.
#
# Microsoft, "Run and RunOnce registry keys" (21 Feb 2026): a line may have 260 characters; without the "!" before its name
# it would be gone before it has run; one for the whole computer waits until an administrator signs in. Ensemble installs
# for one person (perMachine: false), administrator or not, so the line is that person's, like the entry in the list of apps.
!define ENSEMBLE_SIGN_IN "Software\Microsoft\Windows\CurrentVersion\RunOnce"
!macro ensembleWayBack
  Push $R9
  Push $R8
  ${StdUtils.GetParentPath} $R9 "$INSTDIR"
  ${StdUtils.GetFileNamePart} $R8 "$INSTDIR"
  StrCpy $R9 `cmd.exe /d /c cd /d "$R9"&&if not exist "$R8" if exist "$R8.old\${APP_EXECUTABLE_FILENAME}" if exist "$R8.old\resources\app.asar" ren "$R8.old" "$R8"`
  StrLen $R8 $R9
  ${if} $R8 > 259
    !insertmacro ensembleNote "no way back noted: the path is too long"
  ${else}
    WriteRegStr HKCU "${ENSEMBLE_SIGN_IN}" "!${PRODUCT_NAME}" $R9
    # On the disk before the first folder is moved: Windows itself takes its time to write it.
    System::Call 'advapi32::RegFlushKey(p 0x80000001)'
  ${endIf}
  ClearErrors
  Pop $R8
  Pop $R9
!macroend
!macro ensembleNoWayBack
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    DeleteRegValue HKCU "${ENSEMBLE_SIGN_IN}" "!${PRODUCT_NAME}"
  ${endIf}
  ClearErrors
!macroend

# Is every file there in FOLDER? Leaves the first that is not in $ensMissing.
!macro ensembleCompleteIn FOLDER
  Push $INSTDIR
  StrCpy $INSTDIR "${FOLDER}"
  !insertmacro ensembleComplete
  Pop $INSTDIR
!macroend

# $ensReady is "yes" when "ensemble.next" is this very build, whole. The build is known by the checksum of its archive.
!macro ensembleNextReady
  StrCpy $ensReady ""
  ClearErrors
  FileOpen $0 "$ensNext\ensemble-ready.txt" r
  ${ifNot} ${Errors}
    FileRead $0 $1
    FileClose $0
    ${if} $1 == "${VERSION} ${APP_64_HASH}"
      !insertmacro ensembleCompleteIn "$ensNext"
      ${if} $ensMissing == ""
        StrCpy $ensReady "yes"
      ${endIf}
    ${endIf}
  ${endIf}
  ClearErrors
!macroend

# Unpacks into "ensemble.next" and checks it. $ensReady is "yes" when it is whole.
!macro ensembleUnpackNext
  StrCpy $ensReady ""
  RMDir /r "$ensNext"
  ClearErrors
  CreateDirectory "$ensNext"
  !ifdef COMPRESS
    SetCompress off
  !endif
  # The same archive the builder embeds: the compiler keeps one copy of equal data.
  File "/oname=$PLUGINSDIR\ensemble-app.7z" "${APP_64}"
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  ${ifNot} ${Errors}
    SetOutPath "$ensNext"
    Nsis7z::Extract "$PLUGINSDIR\ensemble-app.7z"
    !ifdef UNINSTALLER_ICON
      File "/oname=uninstallerIcon.ico" "${UNINSTALLER_ICON}"
    !endif
    File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
    # The current folder of any program, this one too, cannot be renamed.
    SetOutPath "$PLUGINSDIR"
    !insertmacro ensembleSay "Checking every file"
    !insertmacro ensembleCompleteIn "$ensNext"
    ${if} $ensMissing == ""
      ClearErrors
      FileOpen $0 "$ensNext\ensemble-ready.txt" w
      FileWrite $0 "${VERSION} ${APP_64_HASH}"
      FileClose $0
      ${ifNot} ${Errors}
        StrCpy $ensReady "yes"
      ${endIf}
    ${endIf}
  ${endIf}
  Delete "$PLUGINSDIR\ensemble-app.7z"
  ${if} $ensReady == ""
    RMDir /r "$ensNext"
  ${endIf}
  ClearErrors
!macroend

# A shortcut as the builder makes it (installer.nsh, whose macros use a variable that does not exist yet here): new on a
# first install, renamed when its name changed, and otherwise as the person left it, also when they threw it away.
!macro ensembleLink NEW OLD
  ${if} $ensKeepLinks == "false"
    CreateShortCut "${NEW}" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "${NEW}" "${APP_ID}"
  ${elseif} "${OLD}" != "${NEW}"
  ${andIf} ${FileExists} "${OLD}"
    Rename "${OLD}" "${NEW}"
    WinShell::UninstShortcut "${OLD}"
    WinShell::SetLnkAUMI "${NEW}" "${APP_ID}"
  ${endIf}
!macroend

# Everything that makes the swapped folder the installed app: what Windows lists, and the shortcuts.
!macro ensembleRegister
  SetOutPath $INSTDIR
  !insertmacro registryAddInstallInfo
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !insertmacro ensembleLink "$newStartMenuLink" "$oldStartMenuLink"
  !endif
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ${ifNot} ${isNoDesktopShortcut}
      !insertmacro ensembleLink "$newDesktopLink" "$oldDesktopLink"
      System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
    ${endIf}
  !endif
  SetOutPath "$PLUGINSDIR"
  ClearErrors
!macroend

# Opens the program in $INSTDIR, never with elevated rights. $ensProcess is its handle, or 0 when it cannot be had.
!macro ensembleOpen ARGS
  StrCpy $ensProcess 0
  ${ifNot} ${UAC_IsAdmin}
    ${StdUtils.ExecShellWaitEx} $0 $ensProcess "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "${ARGS}"
    # The plug-in writes a handle as "hProc:000002A4".
    ${if} $0 == "ok"
      StrCpy $ensProcess $ensProcess "" 6
      IntOp $ensProcess 0x$ensProcess + 0
    ${else}
      StrCpy $ensProcess 0
    ${endIf}
  ${else}
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "${ARGS}"
  ${endIf}
!macroend

# Room for the new version beside the old one. An app that is still closing is waited for before it is opened again.
!macro ensembleSwapRoom
  ${if} ${isUpdated}
  ${andIf} ${isForceRun}
    StrCpy $1 0
    ${Do}
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
      ${if} $0 != 0
      ${orIf} $1 >= 40
        ${ExitDo}
      ${endIf}
      IntOp $1 $1 + 1
      Sleep 250
    ${Loop}
  ${endIf}
  !insertmacro ensembleRoomCheck
!macroend

!macro ensembleSwapInstall
  !insertmacro ensembleSwapVars
  !insertmacro ensembleFileVars
  !insertmacro ensembleEmbedChecklist
  !define ENSEMBLE_LISTED

  StrCpy $ensNext "$INSTDIR.next"
  StrCpy $ensOld "$INSTDIR.old"
  SetOutPath "$PLUGINSDIR"
  ${StdUtils.TestParameter} $ensPrepare "prepare"
  ${GetParent} "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" $ensLog
  CreateDirectory "$ensLog"
  StrCpy $ensLog "$ensLog\setup-log.txt"
  Delete "$ensLog"
  System::Call 'kernel32::GetTickCount()i.s'
  Pop $ensBegan
  !insertmacro ensembleNote "${VERSION} ${APP_64_HASH}, prepare: $ensPrepare"

  # A folder that is a link to another place: renaming would bring the app back to this drive. The builder's way.
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR")i.r0'
  ${if} $0 != -1
    IntOp $0 $0 & 0x400
    ${if} $0 != 0
      StrCmp $ensPrepare "true" 0 ens_close
        SetErrorLevel 6
        Quit
    ${endIf}
  ${endIf}

  !insertmacro ensembleNextReady

  ${if} $ensPrepare == "true"
    # Beside a team at work: everything else on the computer goes first.
    System::Call 'kernel32::SetPriorityClass(p -1, i 0x4000)'
    ${if} $ensReady == ""
      !insertmacro ensembleUnpackNext
    ${endIf}
    ${if} $ensReady == ""
      SetErrorLevel 4
      Quit
    ${endIf}
    !insertmacro quitSuccess
  ${endIf}

  # Unpacking happens beside the installed version, so an app that is closing may take its time: only the change of places
  # needs it gone. A folder that can be renamed has nothing open in it, which is quicker to see and surer than a list of
  # processes. So its programs are looked for and closed only when it stays busy, or when somebody runs the installer by
  # hand while Ensemble is open.
  StrCpy $ensTries 16
  ${ifNot} ${isUpdated}
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
    ${if} $0 == 0
      Goto ens_close
    ${endIf}
  ${endIf}
  Goto ens_ready

  ens_close:
  !insertmacro ensembleNote "closing the app"
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  # The check above counts its finds in a way that misses a single one, such as a helper that outlived the app.
  System::Call 'kernel32::SetEnvironmentVariableW(w "ENSEMBLE_DIR", w "$INSTDIR\")'
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith($$env:ENSEMBLE_DIR, 'OrdinalIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
  Pop $0
  StrCpy $ensTries -40

  ens_ready:
  StrCmp $ensReady "" 0 ens_swap
  !insertmacro ensembleSwapRoom
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR")i.r0'
  ${if} $0 != -1
    IntOp $0 $0 & 0x400
    StrCmp $0 0 0 ens_stock
  ${endIf}
  !insertmacro ensembleNote "unpacking"
  !insertmacro ensembleUnpackNext
  StrCmp $ensReady "" ens_stock

  ens_swap:
  !insertmacro ensembleNote "ready, changing places"
  !insertmacro ensembleSay "Putting it in place"
  # What the person did with the shortcuts stays as they left it.
  StrCpy $ensKeepLinks "false"
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KeepShortcuts
  ${if} $0 == "true"
  ${andIf} ${FileExists} "$appExe"
    StrCpy $ensKeepLinks "true"
  ${endIf}
  ReadRegStr $ensWas SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"

  # A folder that is empty (made for a first install) goes; one with anything in it is kept beside.
  RMDir "$INSTDIR"
  ${if} ${FileExists} "$INSTDIR\*.*"
    ${if} ${FileExists} "$ensOld\*.*"
      Rename "$ensOld" "$PLUGINSDIR\older"
      RMDir /r "$ensOld"
    ${endIf}
    !insertmacro ensembleWayBack
    ens_aside:
      ClearErrors
      Rename "$INSTDIR" "$ensOld"
      ${if} ${Errors}
        # Counts 16 down to 0 while the app closes by itself (4 seconds), then its programs are closed, then -40 up to 0.
        StrCmp $ensTries 0 ens_stock
        Sleep 250
        ${if} $ensTries > 0
          IntOp $ensTries $ensTries - 1
          StrCmp $ensTries 0 ens_close ens_aside
        ${endIf}
        IntOp $ensTries $ensTries + 1
        Goto ens_aside
      ${endIf}
  ${endIf}

  # A virus scanner may still be reading the new files.
  StrCpy $ensTries 0
  ens_in:
    ClearErrors
    Rename "$ensNext" "$INSTDIR"
    ${if} ${Errors}
      IntOp $ensTries $ensTries + 1
      ${if} $ensTries < 60
        Sleep 250
        Goto ens_in
      ${endIf}
      Rename "$ensOld" "$INSTDIR"
      Goto ens_stock
    ${endIf}
  !insertmacro ensembleNoWayBack

  Delete "$INSTDIR\ensemble-ready.txt"
  # The app takes this away once its window is there (src/main/update-ready.ts).
  ClearErrors
  FileOpen $0 "$INSTDIR\first-start.txt" w
  FileWrite $0 "${VERSION}"
  FileClose $0
  !insertmacro ensembleRegister
  !insertmacro ensembleNote "in place"

  ${ifNot} ${Silent}
  ${orIf} ${isForceRun}
    !insertmacro ensembleSay "Opening Ensemble"
    ${if} ${isUpdated}
      !insertmacro ensembleOpen "--updated"
    ${else}
      !insertmacro ensembleOpen ""
    ${endIf}
    !insertmacro ensembleWatch
  ${endIf}
  # What the next update is compared with, so that it only downloads what is different.
  ${ifNot} ${Silent}
    HideWindow
  ${endIf}
  !insertmacro copyFile "$EXEPATH" "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  !insertmacro quitSuccess

  ens_stock:
  # The builder's own way from here on, as before 8.6.
  !insertmacro ensembleNote "file by file"
  !insertmacro ensembleNoWayBack
  RMDir /r "$ensNext"
  SetOutPath $INSTDIR
  ClearErrors
!macroend

# Stays until the new version has opened. One that ends before that cannot start here: the old one comes back.
!macro ensembleWatch
  StrCpy $ensTries 0
  ens_watch:
    ${ifNot} ${FileExists} "$INSTDIR\first-start.txt"
      Goto ens_opened
    ${endIf}
    IntOp $ensTries $ensTries + 1
    # A minute with the program still running: it is slow, not broken. Its old version is kept until it has opened.
    ${if} $ensTries > 300
      Goto ens_opened
    ${endIf}
    Sleep 200
    ${if} $ensProcess == 0
      Goto ens_watch
    ${endIf}
    System::Call 'kernel32::WaitForSingleObject(p $ensProcess, i 0)i.r0'
    StrCmp $0 0 0 ens_watch
  # It has ended. Another one may have been opened by hand meanwhile, and is the one that opens.
  StrCpy $ensTries 0
  ens_ended:
    ${ifNot} ${FileExists} "$INSTDIR\first-start.txt"
      Goto ens_opened
    ${endIf}
    IntOp $ensTries $ensTries + 1
    ${if} $ensTries < 25
      Sleep 200
      Goto ens_ended
    ${endIf}
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
  !insertmacro ensembleNote "ended before it had opened, others running: $0"
  ${if} $0 == 0
    Goto ens_opened
  ${endIf}
  ${ifNot} ${FileExists} "$ensOld\${APP_EXECUTABLE_FILENAME}"
    Goto ens_opened
  ${endIf}

  RMDir /r "$ensNext"
  !insertmacro ensembleWayBack
  StrCpy $ensTries 0
  ens_undo:
    ClearErrors
    Rename "$INSTDIR" "$ensNext"
    ${if} ${Errors}
      IntOp $ensTries $ensTries + 1
      ${if} $ensTries < 40
        Sleep 250
        Goto ens_undo
      ${endIf}
      !insertmacro ensembleNote "could not be undone"
      !insertmacro ensembleNoWayBack
      Goto ens_opened
    ${endIf}
  StrCpy $ensTries 0
  ens_back:
    ClearErrors
    Rename "$ensOld" "$INSTDIR"
    ${if} ${Errors}
    ${andIf} $ensTries < 40
      IntOp $ensTries $ensTries + 1
      Sleep 250
      Goto ens_back
    ${endIf}
  !insertmacro ensembleNoWayBack
  !insertmacro ensembleNote "undone"
  ${if} $ensWas != ""
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$ensWas"
  ${endIf}
  !insertmacro ensembleOpen "--update-undone=${VERSION}"
  !insertmacro ensembleNote "opened the one before"
  ${ifNot} ${Silent}
    HideWindow
  ${endIf}
  RMDir /r "$ensNext"
  !insertmacro ensembleNote "tidied"
  # The version that is back says it itself (--update-undone). One from before 8.6 does not know the word.
  ${VersionCompare} "$ensWas" "8.5.999" $0
  ${if} $0 != 1
    MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST "Ensemble ${VERSION} could not start on this computer, so the version you had is back. Your chats and notes were not touched." /SD IDOK
  ${endIf}
  SetErrorLevel 5
  Quit
  ens_opened:
!macroend
