# A standalone UI test. No registry writes, process checks, application files or launches.
# The window stays up PREVIEW_HOLD_MS milliseconds (2000 unless the compile says otherwise).
!ifndef PREVIEW_HOLD_MS
  !define PREVIEW_HOLD_MS 2000
!endif
Unicode true
RequestExecutionLevel user
!define ONE_CLICK
!include "${BUILD_RESOURCES_DIR}\setup.nsh"
!include MUI2.nsh
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!addplugindir /x86-unicode "${PLUGINS}"
OutFile "${OUTPUT}"
Name "Ensemble"
Icon "${BUILD_RESOURCES_DIR}\icon.ico"
LangString installing ${LANG_ENGLISH} "Installing, please wait..."
!insertmacro customHeader
ShowInstDetails nevershow
Var checked
!macro IS_POWERSHELL_AVAILABLE
  StrCpy $checked "first"
!macroend
!macro _CHECK_APP_RUNNING
  StrCmp $checked "first" +2
    Abort
  StrCpy $checked "both"
!macroend
Section
  SetDetailsPrint none
  IfSilent test
    InitPluginsDir
    File /oname=$PLUGINSDIR\installerHeaderico.ico "${BUILD_RESOURCES_DIR}\icon.ico"
    SpiderBanner::Show /MODERN /ICON "$PLUGINSDIR\installerHeaderico.ico"
    FindWindow $0 "#32770" "" $hwndparent
    FindWindow $0 "#32770" "" $hwndparent $0
    GetDlgItem $0 $0 1000
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(installing)"
  test:
  !insertmacro customCheckAppRunning
  StrCmp $checked "both" +2
    Abort
  IfSilent quiet
  Sleep ${PREVIEW_HOLD_MS}
  SetErrorLevel 0
  Quit
  quiet:
    StrCmp $ensPanel "" +2
      Abort
    SetErrorLevel 0
    Quit
SectionEnd
