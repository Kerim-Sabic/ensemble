# Hook after the builder has included its normal process-check support. The
# uninstaller and install-on-quit keep their standard behavior.
!ifdef BUILD_UNINSTALLER
  # What an update left beside the app goes with it, and so do the kept installer (some 400 MB, sometimes twice that) and the
  # line that starts Ensemble with Windows. Not when an update calls the uninstaller.
  # What the person made stays, and is named: chats, notes and settings are not deleted by a program that nobody asked to.
  !macro customUnInstall
    ${ifNot} ${isUpdated}
      Push $R0
      Push $R1
      Push $R2
      # Not when an installer clears the old version away to put a new one in its place: that says /KEEP_APP_DATA.
      ClearErrors
      ${GetParameters} $R0
      ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
      ${if} ${Errors}
        # The section is always silent. Only somebody who removes Ensemble by hand, without /S, is told.
        ClearErrors
        ${GetParameters} $R0
        ${GetOptions} $R0 "/S" $R1
        ${if} ${Errors}
        ${andIf} ${FileExists} "$APPDATA\${PRODUCT_NAME}\*.*"
          MessageBox MB_OK|MB_ICONINFORMATION "Ensemble is removed now. Your chats, notes and settings stay in this folder, in case you come back:$\r$\n$\r$\n$APPDATA\${PRODUCT_NAME}$\r$\n$\r$\nDelete it yourself if you no longer want them. Your projects and Claude Code are not touched."
        ${endIf}
        !ifdef APP_INSTALLER_STORE_FILE
          # "ensemble-updater\installer.exe": the folder is Ensemble's own, below the person's local data.
          ${GetParent} "${APP_INSTALLER_STORE_FILE}" $R0
          ${if} $R0 != ""
            RMDir /r "$LOCALAPPDATA\$R0"
          ${endIf}
        !endif
        # Electron writes it under the app's id. Only when it opens the program that is being removed.
        ClearErrors
        ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
        ${ifNot} ${Errors}
          StrLen $R1 "$INSTDIR\"
          StrCpy $R2 $R0 1
          ${if} $R2 == '"'
            StrCpy $R0 $R0 "" 1
          ${endIf}
          StrCpy $R0 $R0 $R1
          ${if} $R0 == "$INSTDIR\"
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
            DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
          ${endIf}
        ${endIf}
      ${endIf}
      Pop $R2
      Pop $R1
      Pop $R0
      RMDir /r "$INSTDIR.next"
      RMDir /r "$INSTDIR.old"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\RunOnce" "!${PRODUCT_NAME}"
      ClearErrors
    ${endIf}
  !macroend
!else
  !ifdef ONE_CLICK
    # Free space before anything is removed, and every file in place after copying (setup-room.nsh).
    !include LogicLib.nsh
    !include "${BUILD_RESOURCES_DIR}\setup-room.nsh"
    !ifndef ENSEMBLE_PREVIEW_SCALE
      !insertmacro ensembleFileCheck
    !endif
    # The new version is made ready beside the installed one, then two folders change names.
    !include "${BUILD_RESOURCES_DIR}\setup-swap.nsh"
    !macro customHeader
      # The stock installer does not declare DPI awareness, so on a 125%+ display
      # Windows draws it small and stretches the picture: soft text and logo. Declared
      # aware, setup-window.nsh (which already scales every size by the real DPI) draws
      # crisp at 100%, 150%, 200%. Silent runs have no window and are unaffected.
      ManifestDPIAware true
      # The app looks for this before it runs an installer with --prepare (src/main/update-ready.ts): one that does not
      # know the word would install, and close the app that asked.
      !ifndef ENSEMBLE_PREVIEW_SCALE
        VIAddVersionKey /LANG=1033 "EnsemblePrepare" "1"
      !endif
      !include "${BUILD_RESOURCES_DIR}\setup-window.nsh"
    !macroend
    # "Restart now" shows the installer's window and progress, whichever version asked for it. Started silently (as
    # every version up to 7.0.1 does), an update took about 3.5 minutes with nothing on screen and looked like a crash
    # (15 Dec 2026). An update on a plain quit has no --force-run and stays silent. SetSilent works only in .onInit,
    # which is where the builder inserts customInit.
    !macro customInit
      ${if} ${isUpdated}
      ${andIf} ${isForceRun}
        SetSilent normal
      ${endIf}
    !macroend
    # Only an explicit "Restart now" passes both flags. The stock launcher
    # prefers a .lnk, even when that shortcut still points at an old install.
    # Launch the file we just installed. Never pass elevated rights to the app.
    !macro customInstall
      ${if} ${isUpdated}
      ${andIf} ${isForceRun}
        StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${ifNot} ${UAC_IsAdmin}
          ClearErrors
          Exec '"$launchLink" --updated'
          ${ifNot} ${Errors}
            !insertmacro quitSuccess
          ${endIf}
          ClearErrors
        ${endIf}
        # Elevated or Exec failed. Fall through to the builder's
        # ExecShellAsUser with the same absolute executable path.
      ${endIf}
    !macroend
  !endif
!endif
