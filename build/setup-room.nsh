# Room and completeness for updates (Ensemble 7.0.1).
#
# What went wrong (15 Dec 2026, 7.0.0): a silent update on a nearly full C: unpacked only part of the app.
# electron-builder's extractUsing7za (templates/nsis/include/extractAppPackage.nsh) never checks the result of
# Nsis7z::Extract, so the copy that follows "succeeded" with the last files of the archive missing. The archive is
# in path order and ends with resources.pak, snapshot_blob.bin, v8_context_snapshot.bin, vk_swiftshader* and
# vulkan-1.dll, so Ensemble.exe was in place without its V8 startup snapshot, and every start died at once with
# "FATAL:gin\v8_initializer.cc:664 Error loading V8 startup snapshot file" until the installer was run again.
#
# Check free space before the previous version is touched. After copying, compare each file
# with the final archive. A different file or extra data in the folder cannot mask a short copy.
# scripts/check-windows-room.mjs exercises these hooks without installing or launching Ensemble.
!include FileFunc.nsh

# APP_64 is the actual 7z selected by electron-builder. The temporary file belongs to this
# makensis invocation only. A missing archive or a failed listing must stop the build.
!macro ensembleEmbedChecklist
  !ifndef APP_64
    !error "The Windows installer requires an x64 payload"
  !endif
  !tempfile ENSEMBLE_CHECKLIST
  !system 'node "${BUILD_RESOURCES_DIR}\..\scripts\windows-payload.cjs" "${APP_64}" "${ENSEMBLE_CHECKLIST}" "${APP_EXECUTABLE_FILENAME}"' = 0
  File "/oname=$PLUGINSDIR\ensemble-files.txt" "${ENSEMBLE_CHECKLIST}"
  !delfile "${ENSEMBLE_CHECKLIST}"
  !undef ENSEMBLE_CHECKLIST
!macroend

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
      StrCpy $ensMissing "${FILE} is missing"
    ${else}
      FileSeek $ensHandle 0 END $ensSize
      FileClose $ensHandle
      ${if} $ensSize < ${MIN}
        StrCpy $ensMissing "${FILE} is incomplete"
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
  # The last file of the archive.
  !insertmacro ensembleHas "vulkan-1.dll" 100000
  ${if} $ensMissing == ""
    Call ensembleCheckList
  ${endIf}
!macroend

# Read names as data, never as installer commands. GetFileAttributesExW checks the real
# size without opening the file for reading. An unrelated extra file is harmless.
#
# A function, not a macro: in a section with a window, setup tells the progress bar about every single instruction, and
# this list has some 35,000 files. Made ready beforehand, an update still took over three minutes that way on a build
# machine (22 Dec 2026). What is reached through Call moves no bar. Insert this outside of sections.
!macro ensembleFileCheck
  Var ensMissing
  Var ensHandle
  Var ensSize
  Function ensembleCheckList
    System::Store S
    ClearErrors
    FileOpen $0 "$PLUGINSDIR\ensemble-files.txt" r
    ${if} ${Errors}
      StrCpy $ensMissing "Setup could not read its file list"
    ${else}
      System::Alloc 36
      Pop $3
      ${if} $3 == 0
        StrCpy $ensMissing "Setup could not allocate memory to check the files"
      ${else}
        ${Do}
          ClearErrors
          FileReadUTF16LE $0 $1
          ${if} ${Errors}
            StrCpy $ensMissing "Setup could not read its complete file list"
            ${ExitDo}
          ${endIf}
          ${if} $1 == "END$\r$\n"
            ${ExitDo}
          ${endIf}
          # 0x12345678, a space, a relative path, then CRLF.
          StrCpy $2 $1 10
          StrCpy $1 $1 -2 11
          # Setup's own instructions first: ten times as quick as a call to Windows through the plug-in, of which 30,000 files
          # need two each. They can only say that a file is right. Whatever they do not say that of is looked at below.
          ClearErrors
          FileOpen $7 "$INSTDIR\$1" r
          ${ifNot} ${Errors}
            FileSeek $7 0 END $8
            FileClose $7
            IntOp $8 $8 ^ $2
            ${if} $8 == 0
              ${Continue}
            ${endIf}
          ${endIf}
          System::Call 'kernel32::GetFileAttributesExW(w "$INSTDIR\$1", i 0, p r3)i.r4'
          ${if} $4 == 0
            StrCpy $ensMissing "Setup could not find or read $1"
            ${ExitDo}
          ${endIf}
          # WIN32_FILE_ATTRIBUTE_DATA: attributes, three FILETIMEs, high and low size.
          System::Call '*$3(i.r4, l, l, l, i.r5, i.r6)'
          IntOp $4 $4 & 0x10
          ${if} $4 != 0
            StrCpy $ensMissing "A folder is blocking the file $1"
            ${ExitDo}
          ${endIf}
          # Compare bits, since the list uses hex and System returns decimal.
          IntOp $6 $6 ^ $2
          ${if} $5 != 0
          ${orIf} $6 != 0
            StrCpy $ensMissing "$1 has an unexpected size"
            ${ExitDo}
          ${endIf}
        ${Loop}
        System::Free $3
      ${endIf}
      FileClose $0
    ${endIf}
    System::Store L
    ClearErrors
  FunctionEnd
!macroend

!macro customFiles_x64
  # In the real installer setup-swap.nsh, which comes first, has it already.
  !ifndef ENSEMBLE_LISTED
    !insertmacro ensembleEmbedChecklist
  !endif
  !insertmacro ensembleComplete
  ${if} $ensMissing != ""
    DetailPrint `After copying, $ensMissing. Unpacking again in place.`
    # The temporary copy is what usually used up the disk: delete it first.
    RMDir /r "$PLUGINSDIR\7z-out"
    SetOutPath $INSTDIR
    Nsis7z::Extract "$PLUGINSDIR\app-$packageArch.7z"
    !insertmacro ensembleComplete
    ${if} $ensMissing != ""
      !insertmacro ensembleTell "Ensemble could not finish installing.$\r$\n$\r$\n$ensMissing.$\r$\n$\r$\nCheck your free space and close apps using that folder. Then run the installer again.$\r$\n$EXEPATH"
      SetErrorLevel 3
      Quit
    ${endIf}
  ${endIf}
!macroend
