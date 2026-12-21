import express, { Express } from 'express';
import http from 'http';
import mongoose from 'mongoose';
import morgan from 'morgan';
import config from './config';
import errorHandler from './middleware/errorHandler';
import routes from './routes/routes';

const cors = require('cors');
const cookieParser = require('cookie-parser');

const app: Express = express();
mongoose.connect(
  config.mongoUri,
  {
    autoIndex: true,
  },
  (err) => {
    if (err) {
      console.error('Could not connect to MongoDB:\n', err);
      return;
    }
    console.log('Connected to MongoDB');
  }
);

app.use(morgan('dev'));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['POST', 'PUT', 'GET', 'OPTIONS', 'PATCH', 'DELETE'],
    optionsSuccessStatus: 204,
  })
);

app.use('/', routes);
app.use((req, res) => {
  const error = new Error('not found');
  return res.status(404).json({
    message: error.message,
  });
});
app.use(errorHandler);

const httpServer = http.createServer(app);
httpServer.listen(config.port, () => console.log(`The server is running on port ${config.port}`));
