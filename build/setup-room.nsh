# Room and completeness for updates (Ensemble 7.0.1).
#
# What went wrong (15 Dec 2026, 7.0.0): a silent update on a nearly full C: unpacked only part of the app.
# electron-builder's extractUsing7za (templates/nsis/include/extractAppPackage.nsh) never checks the result of
# Nsis7z::Extract, so the copy that follows "succeeded" with the last files of the archive missing. The archive is
# in path order and ends with resources.pak, snapshot_blob.bin, v8_context_snapshot.bin, vk_swiftshader* and
# vulkan-1.dll, so Ensemble.exe was in place without its V8 startup snapshot, and every start died at once with
# "FATAL:gin\v8_initializer.cc:664 Error loading V8 startup snapshot file" until the installer was run again.
#
# Two guards:
#  1. ensembleRoomCheck, before anything of the installed version is touched (inserted in customCheckAppRunning,
#     right after the old app has exited): enough free space for the update, or stop with the installed version as it was,
#     say why, and on "Restart now" open it again.
#  2. customFiles_x64, right after the files are copied: the files Electron cannot start without, and the last
#     file of the archive, are there and not empty. If not, the temporary copy is deleted (which frees its space)
#     and the archive is unpacked again straight into the folder. If that fails too, say so plainly instead of
#     leaving a program that cannot start.
#
# A message box without /SD shows even in a silent install (NSIS's own Examples/silent.nsi), which is what a person
# who pressed Restart needs. scripts/check-windows-room.mjs compiles these macros with the builder's makensis and
# runs every case in a scratch folder (ENSEMBLE_ROOM_TEST writes the messages to a file instead of showing them).

!include FileFunc.nsh

!ifdef ENSEMBLE_ROOM_TEST
  Var ensLog
!endif

# What the person reads. Never two quotes in TEXT.
!macro ensembleTell TEXT
  !ifdef ENSEMBLE_ROOM_TEST
    FileOpen $ensLog "$EXEDIR\told.txt" a
    FileSeek $ensLog 0 END
    FileWrite $ensLog "${TEXT}$\r$\n"
    FileClose $ensLog
  !else
    MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST "${TEXT}"
  !endif
!macroend

# Megabytes as "2.1 GB" into OUT.
!macro ensembleGB MB OUT
  IntOp $ensGB ${MB} / 1024
  IntOp $ensTenth ${MB} % 1024
  IntOp $ensTenth $ensTenth * 10
  IntOp $ensTenth $ensTenth / 1024
  StrCpy ${OUT} "$ensGB.$ensTenth GB"
!macroend

# Open the installed version again, as the person who pressed Restart expects, never with elevated rights.
!macro ensembleReopen
  ${ifNot} ${UAC_IsAdmin}
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${else}
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" ""
  ${endIf}
!macroend

!macro ensembleNoRoom DRIVE NEED
  StrCpy $ensDriveName "${DRIVE}" 2
  !insertmacro ensembleGB ${NEED} $ensNeedText
  !insertmacro ensembleGB $ensFree $ensFreeText
  ${if} ${isUpdated}
    # On a plain quit nobody is waiting: the update waits for the next start and the installed app is untouched.
    ${if} ${isForceRun}
      !insertmacro ensembleTell "Ensemble could not install the update, so nothing was changed.$\r$\n$\r$\nThe update needs about $ensNeedText free on $ensDriveName and $ensFreeText is free. Free up some space, then choose Restart again in Ensemble.$\r$\n$\r$\nEnsemble opens again now."
      !insertmacro ensembleReopen
    ${endIf}
  ${else}
    !insertmacro ensembleTell "Ensemble needs about $ensNeedText free on $ensDriveName to install and $ensFreeText is free.$\r$\n$\r$\nFree up some space, then run this installer again."
  ${endIf}
  SetErrorLevel 2
  Quit
!macroend

!macro ensembleRoomOn DRIVE NEED
  ClearErrors
  ${DriveSpace} "${DRIVE}" "/D=F /S=M" $ensFree
  # A drive whose free space cannot be read is not judged.
  ${ifNot} ${Errors}
  ${andIf} $ensFree < ${NEED}
    !insertmacro ensembleNoRoom "${DRIVE}" ${NEED}
  ${endIf}
!macroend

!macro ensembleRoomCheck
  Var /GLOBAL ensFree
  Var /GLOBAL ensNeed
  Var /GLOBAL ensAppMB
  Var /GLOBAL ensTempDrive
  Var /GLOBAL ensDirDrive
  Var /GLOBAL ensDirNeed
  Var /GLOBAL ensDriveName
  Var /GLOBAL ensNeedText
  Var /GLOBAL ensFreeText
  Var /GLOBAL ensGB
  Var /GLOBAL ensTenth
  !ifdef ENSEMBLE_ROOM_TEST_APP_MB
    StrCpy $ensAppMB ${ENSEMBLE_ROOM_TEST_APP_MB}
  !else ifdef APP_64_UNPACKED_SIZE
    IntOp $ensAppMB ${APP_64_UNPACKED_SIZE} / 1024
  !else
    StrCpy $ensAppMB 1500
  !endif
  # %TEMP% holds the archive (about a third of the app) and the unpacked copy at once.
  IntOp $ensNeed $ensAppMB * 13
  IntOp $ensNeed $ensNeed / 10
  IntOp $ensNeed $ensNeed + 300
  StrCpy $ensTempDrive $PLUGINSDIR 3
  StrCpy $ensDirDrive $INSTDIR 3
  ${if} $ensDirDrive == $ensTempDrive
    # One drive. An update frees the old version before copying the new one; a first install has nothing to free.
    ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      IntOp $ensNeed $ensNeed + $ensAppMB
    ${endIf}
    !insertmacro ensembleRoomOn $ensTempDrive $ensNeed
  ${else}
    !insertmacro ensembleRoomOn $ensTempDrive $ensNeed
    IntOp $ensDirNeed $ensAppMB + 300
    !insertmacro ensembleRoomOn $ensDirDrive $ensDirNeed
  ${endIf}
!macroend

# Leaves in $ensMissing the first file that is missing or smaller than MIN bytes, if any.
!macro ensembleHas FILE MIN
  ${if} $ensMissing == ""
    ClearErrors
    FileOpen $ensHandle "$INSTDIR\${FILE}" r
    ${if} ${Errors}
      StrCpy $ensMissing "${FILE}"
    ${else}
      FileSeek $ensHandle 0 END $ensSize
      FileClose $ensHandle
      ${if} $ensSize < ${MIN}
        StrCpy $ensMissing "${FILE}"
      ${endIf}
    ${endIf}
  ${endIf}
!macroend

!macro ensembleComplete
  StrCpy $ensMissing ""
  !insertmacro ensembleHas "${APP_EXECUTABLE_FILENAME}" 1000000
  !insertmacro ensembleHas "icudtl.dat" 1000000
  !insertmacro ensembleHas "resources\app.asar" 1000000
  !insertmacro ensembleHas "resources.pak" 1000000
  !insertmacro ensembleHas "snapshot_blob.bin" 100000
  !insertmacro ensembleHas "v8_context_snapshot.bin" 100000
  # The last file of the archive: present only if unpacking and copying reached the end.
  !insertmacro ensembleHas "vulkan-1.dll" 100000
!macroend

!macro customFiles_x64
  Var /GLOBAL ensMissing
  Var /GLOBAL ensHandle
  Var /GLOBAL ensSize
  !insertmacro ensembleComplete
  ${if} $ensMissing != ""
    DetailPrint `"$ensMissing" is missing or empty after copying. Unpacking again in place.`
    # The temporary copy is what usually used up the disk: delete it first.
    RMDir /r "$PLUGINSDIR\7z-out"
    SetOutPath $INSTDIR
    Nsis7z::Extract "$PLUGINSDIR\app-$packageArch.7z"
    !insertmacro ensembleComplete
    ${if} $ensMissing != ""
      !insertmacro ensembleTell "Ensemble could not finish installing: $ensMissing is missing, usually because the disk is full.$\r$\n$\r$\nFree up a few GB, then run the installer again:$\r$\n$EXEPATH"
      SetErrorLevel 3
      Quit
    ${endIf}
  ${endIf}
!macroend
