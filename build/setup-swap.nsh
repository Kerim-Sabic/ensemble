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
# It ends with 0 done, 2 no room, 3 files missing afterwards, 4 could not be made ready, 5 taken back because it did not
# open, 6 the folder is a link and nothing can be made ready beside it, 7 Ensemble is open and nobody asked for a restart, 8 not
# installed, the version that was there is untouched.
#
# While the folders change names there is a moment without an "ensemble" folder. Should the power go just then, a line
# left with Windows puts the old one back at the next sign-in (ensembleWayBack).
#
# When the new version cannot be unpacked whole, or something holds the folder, the installed one stays as it is and the
# app says so when it is next open (ensembleKeep). The builder's own way, file by file, removes the old version first. It is
# left for where nothing can be lost or no folder can be made beside: no working Ensemble there, a folder that holds other
# things, a folder that is a link, or a place where nobody may make a folder. It has the checks of setup-room.nsh.
# scripts/check-windows-swap.mjs runs all of it with a stand-in app.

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
  Var /GLOBAL ensUndone
  Var /GLOBAL ensBeside
  Var /GLOBAL ensWhy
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
# $ensBeside is "yes" when a folder could be made there at all.
!macro ensembleUnpackNext
  StrCpy $ensReady ""
  StrCpy $ensBeside ""
  StrCpy $ensMissing ""
  RMDir /r "$ensNext"
  ClearErrors
  CreateDirectory "$ensNext"
  ${ifNot} ${Errors}
    StrCpy $ensBeside "yes"
  ${endIf}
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
# WATCHED is added only where its end can be seen: with elevated rights Windows opens it and gives no handle.
!macro ensembleOpen ARGS WATCHED
  StrCpy $ensProcess 0
  ${ifNot} ${UAC_IsAdmin}
    ${StdUtils.ExecShellWaitEx} $0 $ensProcess "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "${ARGS}${WATCHED}"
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

# Is Ensemble itself open from $INSTDIR? Its helpers are the same program, started with a script: the Cortex connection
# that Claude Code keeps open for as long as it runs itself, the team's tools, the Operator's engine. They are not somebody
# at work in Ensemble. $0 is 7 when it is open and 8 when it is not.
!macro ensembleInUse
  System::Call 'kernel32::SetEnvironmentVariableW(w "ENSEMBLE_DIR", w "$INSTDIR\")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "ENSEMBLE_EXE", w "${APP_EXECUTABLE_FILENAME}")'
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "if (Get-CimInstance Win32_Process -ErrorAction Stop | ? {$$_.Name -eq $$env:ENSEMBLE_EXE -and $$_.Path -and $$_.Path.StartsWith($$env:ENSEMBLE_DIR, 'OrdinalIgnoreCase') -and $$_.CommandLine -notmatch '\.[cm]?js\W*(\s|$$)'}) { exit 7 } else { exit 8 }"`
  Pop $0
  ${if} $0 != 7
  ${andIf} $0 != 8
    # Without PowerShell: any of them counts.
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
    ${if} $0 == 0
      StrCpy $0 7
    ${else}
      StrCpy $0 8
    ${endIf}
  ${endIf}
!macroend

# Ends whatever still runs from $INSTDIR, helpers too.
!macro ensembleEndAll
  System::Call 'kernel32::SetEnvironmentVariableW(w "ENSEMBLE_DIR", w "$INSTDIR\")'
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith($$env:ENSEMBLE_DIR, 'OrdinalIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
  Pop $0
!macroend

# An update on a plain quit, with nobody waiting for it. When Ensemble was opened again meanwhile it is left alone: the
# version that is ready stays beside it for the next quit. An app that is still closing gets some 15 seconds first.
!macro ensembleLeaveOpen
  ${if} ${isUpdated}
  ${andIf} ${Silent}
  ${andIfNot} ${isForceRun}
    StrCpy $1 0
    ${Do}
      !insertmacro ensembleInUse
      IntOp $1 $1 + 1
      ${if} $0 != 7
      ${orIf} $1 > 10
        ${ExitDo}
      ${endIf}
      Sleep 1500
    ${Loop}
    ${if} $0 == 7
      !insertmacro ensembleNote "opened again meanwhile, left for the next quit"
      !insertmacro ensembleNoWayBack
      SetErrorLevel 7
      Quit
    ${endIf}
  ${endIf}
!macroend

# Whether $INSTDIR may be set aside as a whole: it holds Ensemble, or is where Windows says it is. Somebody who chooses a
# folder with other things in it (/D=) keeps them where they are. $0 is "yes" or "".
!macro ensembleOurs
  StrCpy $0 ""
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${orIf} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
    StrCpy $0 "yes"
  ${else}
    ClearErrors
    ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${if} $1 == $INSTDIR
      StrCpy $0 "yes"
    ${endIf}
    ClearErrors
  ${endIf}
!macroend

# Whether there is an Ensemble in $INSTDIR that would be lost. $0 is "yes" or "".
!macro ensembleWorks
  StrCpy $0 ""
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${andIf} ${FileExists} "$INSTDIR\resources\app.asar"
    StrCpy $0 "yes"
  ${endIf}
!macroend

# Ends without having installed anything: the version that is there stays. $ensWhy is "files" when the new one could not be
# unpacked whole, "held" when another program holds a folder. It is written down for the app, which tells the person and
# does not try again by itself (HeldBack in src/main/update-ready.ts). Versions up to 8.5 do not read it.
!macro ensembleKeep
  !insertmacro ensembleNote "not installed, the version that is there stays: $ensWhy. $ensMissing"
  !insertmacro ensembleNoWayBack
  ClearErrors
  ${GetParent} "$ensLog" $1
  FileOpen $0 "$1\not-installed.txt" w
  ${ifNot} ${Errors}
    FileWrite $0 "${VERSION} $ensWhy"
    FileClose $0
  ${endIf}
  ClearErrors
  ${ifNot} ${Silent}
    ${if} $ensWhy == "held"
      StrCpy $1 "Another program is using Ensemble's folder. Close other programs, such as a terminal that is open there, and try again."
    ${else}
      StrCpy $1 "Not every file could be unpacked. The drive may be full, or a virus scanner may have taken a file. Then try again."
    ${endIf}
    ${if} ${isUpdated}
      !insertmacro ensembleTell "Ensemble could not install the update, so nothing was changed.$\r$\n$\r$\n$1$\r$\n$\r$\nEnsemble opens again now."
      !insertmacro ensembleReopen
    ${else}
      !insertmacro ensembleTell "Ensemble ${VERSION} was not installed. The version you have is unchanged.$\r$\n$\r$\n$1"
    ${endIf}
  ${endIf}
  SetErrorLevel 8
  Quit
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
  !insertmacro ensembleEmbedChecklist
  !define ENSEMBLE_LISTED

  StrCpy $ensNext "$INSTDIR.next"
  StrCpy $ensOld "$INSTDIR.old"
  SetOutPath "$PLUGINSDIR"
  ${StdUtils.TestParameter} $ensPrepare "prepare"
  ${GetParent} "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" $ensLog
  CreateDirectory "$ensLog"
  StrCpy $ensUndone "$ensLog\undone.txt"
  StrCpy $ensLog "$ensLog\setup-log.txt"
  Delete "$ensLog"
  System::Call 'kernel32::GetTickCount()i.s'
  Pop $ensBegan
  !insertmacro ensembleNote "${VERSION} ${APP_64_HASH}, prepare: $ensPrepare"

  # This very build could not start here and was taken back. Up to 8.5 Ensemble does not know that and offers it again: it
  # is installed when somebody asks for it, not by itself on a quit, where nobody would see it fail.
  ${if} ${isUpdated}
  ${andIf} ${Silent}
  ${andIfNot} ${isForceRun}
  ${andIf} $ensPrepare != "true"
    ClearErrors
    StrCpy $1 ""
    FileOpen $0 "$ensUndone" r
    ${ifNot} ${Errors}
      FileRead $0 $1
      FileClose $0
    ${endIf}
    ClearErrors
    ${if} $1 == "${VERSION} ${APP_64_HASH}"
      !insertmacro ensembleNote "it was taken back before: not installed by itself"
      SetErrorLevel 5
      Quit
    ${endIf}
  ${endIf}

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
  !insertmacro ensembleLeaveOpen
  !insertmacro ensembleNote "closing the app"
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  # The check above counts its finds in a way that misses a single one, such as a helper that outlived the app.
  !insertmacro ensembleEndAll
  StrCpy $ensTries -40

  ens_ready:
  StrCmp $ensReady "" 0 ens_swap
  !insertmacro ensembleSwapRoom
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR")i.r0'
  ${if} $0 != -1
    IntOp $0 $0 & 0x400
    StrCmp $0 0 0 ens_stock
    # An empty folder goes (RMDir takes no other).
    RMDir "$INSTDIR"
    ${if} ${FileExists} "$INSTDIR\*.*"
      !insertmacro ensembleOurs
      StrCmp $0 "" ens_stock
    ${endIf}
  ${endIf}
  !insertmacro ensembleNote "unpacking"
  !insertmacro ensembleUnpackNext
  ${if} $ensReady == ""
    # Something of the new version is missing. The way that takes the old one away first would meet the same trouble.
    !insertmacro ensembleWorks
    StrCmp "$ensBeside$0" "yesyes" 0 ens_stock
    StrCpy $ensWhy "files"
    Goto ens_keep
  ${endIf}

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
    !insertmacro ensembleOurs
    StrCmp $0 "" ens_stock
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
        StrCmp $ensTries 0 ens_held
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
      StrCpy $ensTries 0
      ${Do}
        ClearErrors
        Rename "$ensOld" "$INSTDIR"
        ${ifNot} ${Errors}
        ${orIf} $ensTries >= 40
          ${ExitDo}
        ${endIf}
        IntOp $ensTries $ensTries + 1
        Sleep 250
      ${Loop}
      Goto ens_held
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
      !insertmacro ensembleOpen "--updated" " --first-start"
    ${else}
      !insertmacro ensembleOpen "" "--first-start"
    ${endIf}
    !insertmacro ensembleWatch
  ${endIf}
  # What the next update is compared with, so that it only downloads what is different.
  ${ifNot} ${Silent}
    HideWindow
  ${endIf}
  !insertmacro copyFile "$EXEPATH" "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  !insertmacro quitSuccess

  # A folder that stays busy, whatever was closed. The new version is whole and waits beside it for the next try.
  ens_held:
  !insertmacro ensembleWorks
  StrCmp $0 "" ens_stock
  StrCpy $ensMissing ""
  StrCpy $ensWhy "held"
  ens_keep:
  !insertmacro ensembleKeep

  ens_stock:
  !insertmacro ensembleLeaveOpen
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
  !insertmacro ensembleInUse
  !insertmacro ensembleNote "ended before it had opened, another one open (7) or not (8): $0"
  ${if} $0 == 7
    Goto ens_opened
  ${endIf}
  ${ifNot} ${FileExists} "$ensOld\${APP_EXECUTABLE_FILENAME}"
    Goto ens_opened
  ${endIf}

  RMDir /r "$ensNext"
  # A helper started from the new version meanwhile would hold its folder.
  !insertmacro ensembleEndAll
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
  ClearErrors
  FileOpen $0 "$ensUndone" w
  ${ifNot} ${Errors}
    FileWrite $0 "${VERSION} ${APP_64_HASH}"
    FileClose $0
  ${endIf}
  ClearErrors
  ${if} $ensWas != ""
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$ensWas"
  ${endIf}
  !insertmacro ensembleOpen "--update-undone=${VERSION}" ""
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
  ${ifNot} ${FileExists} "$INSTDIR\first-start.txt"
    Delete "$ensUndone"
  ${endIf}
!macroend
