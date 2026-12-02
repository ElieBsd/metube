/// <reference types="@angular/localize" />

import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { ShellComponent } from './app/fork/shell.component';


bootstrapApplication(ShellComponent, appConfig)
  .catch((err) => console.error(err));